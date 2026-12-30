import { Router } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth';
import { addAuditLog, getSupplierName } from '../services/domainHelpers';
import { repository } from '../storage/repository';
import { genId, hashPassword, signToken, toPublicUser, verifyPassword } from '../utils/security';

const router = Router();

router.post('/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    res.status(400).json({ error: 'Correo y contraseña requeridos.' });
    return;
  }

  const db = repository.getState();
  const user = db.users.find((u) => u.email.toLowerCase() === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Credenciales inválidas.' });
    return;
  }

  if (user.status === 'pending_approval') {
    res.status(403).json({ error: 'Tu solicitud de acceso está pendiente de aprobación por EMG.' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Tu cuenta no está activa (estatus: ${user.status}).` });
    return;
  }

  const token = signToken({
    uid: user.uid,
    email: user.email,
    role: user.role,
    supplierId: user.supplierId,
  });

  res.json({
    token,
    user: toPublicUser(user, getSupplierName(user.supplierId)),
  });
});

/**
 * Registro híbrido inteligente:
 * - Si supplierId no existe o active=false -> 403
 * - Si supplierId activo + email en authorizedEmails -> status='active' (auto-aprobado)
 * - Si supplierId activo + email nuevo -> status='pending_approval'
 */
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,}$/;
const NEUTRAL_ACCESS_DENIED_MSG =
  'No fue posible validar el acceso con los datos proporcionados. Contacta a Tráfico EMG.';

router.post('/register', async (req, res) => {
  const supplierId = String(req.body?.supplierId || '').trim();
  const displayName = String(req.body?.displayName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!supplierId || !displayName || !email || !STRONG_PASSWORD_REGEX.test(password)) {
    res.status(400).json({
      error:
        'Completa supplierId, displayName, email válido y contraseña segura (mínimo 10 caracteres con mayúscula, minúscula y número).',
    });
    return;
  }

  const db = repository.getState();
  const supplier = db.suppliers.find((s) => s.supplierId === supplierId);
  if (!supplier || !supplier.active) {
    res.status(403).json({ error: NEUTRAL_ACCESS_DENIED_MSG });
    return;
  }

  const existing = db.users.find((u) => u.email.toLowerCase() === email);
  if (existing) {
    res.status(409).json({ error: 'Ya existe una cuenta registrada con este correo electrónico.' });
    return;
  }

  const isAuthorized = supplier.authorizedEmails.some((e) => e.trim().toLowerCase() === email);
  const now = new Date().toISOString();
  const status = isAuthorized ? 'active' : 'pending_approval';

  const newUser = {
    uid: genId('usr'),
    email,
    displayName,
    passwordHash: hashPassword(password),
    role: 'provider_user' as const,
    supplierId: supplier.supplierId,
    status: status as 'active' | 'pending_approval',
    createdAt: now,
    updatedAt: now,
    ...(isAuthorized ? { approvedBy: 'auto_authorized_email', approvedAt: now } : {}),
  };

  db.users.push(newUser);
  addAuditLog({
    actorUid: newUser.uid,
    actorEmail: email,
    actorRole: 'provider_user',
    action: isAuthorized ? 'USER_REGISTER_AUTO_APPROVED' : 'USER_REGISTER_PENDING_APPROVAL',
    entityType: 'user',
    entityId: newUser.uid,
    details: { supplierId: supplier.supplierId, isAuthorized },
  });
  await repository.save();

  res.status(201).json({
    status,
    autoApproved: isAuthorized,
    message: isAuthorized
      ? 'Cuenta auto-aprobada. Tu correo está autorizado en el padrón de EMG; ya puedes iniciar sesión.'
      : 'Solicitud registrada y enviada a aprobación. Un administrador de EMG revisará tu acceso.',
    user: toPublicUser(newUser, supplier.name),
  });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  const user = req.user!;
  res.json({
    user: toPublicUser(user, getSupplierName(user.supplierId)),
  });
});

export default router;
