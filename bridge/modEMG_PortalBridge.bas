Attribute VB_Name = "modEMG_PortalBridge"
Option Compare Database
Option Explicit

' =============================================================================
' modEMG_PortalBridge.bas
' Modulo VBA de referencia para integrar Microsoft Access (Trafico EMG) con el
' Portal de Proveedores EMG (Cloud Run / Antigravity Apps) SIN webhooks Premium
' de Power Automate.
'
' Transporte HTTP: MSXML2.ServerXMLHTTP.6.0
' Autenticacion:   X-EMG-API-Key + X-EMG-Signature (HMAC-SHA256 opcional/config)
'
' Funciones publicas requeridas:
'   - PORTAL_SyncPadronFleteros()
'   - PORTAL_SyncOrdenesCarga()
'   - PORTAL_ImportarSolicitudesCR()
'   - PORTAL_NotificarCRAsignado(portalId, estatus, contrarecibo, comentarios)
'   - PORTAL_SyncQuejas()
'   - PORTAL_ConsultarPrecapturas()
'   - PORTAL_EjecutarSyncFS02()
'
' IMPORTANTE: Este archivo es una plantilla de referencia. No modifica
' automaticamente EMG_UnidadesEspera_BaseEditable.accdb.
' =============================================================================

Private Const PORTAL_BASE_URL As String = "https://portal-proveedores-emg.cloud.run"
Private Const PORTAL_API_KEY As String = "REEMPLAZAR_INTEGRATION_API_KEY"
Private Const PORTAL_HMAC_SECRET As String = "" ' Opcional si INTEGRATION_REQUIRE_HMAC=true
Private Const PORTAL_FS02_SCRIPT As String = "C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\bridge\Sync_Drive_To_FS02.ps1"
Private Const PORTAL_FS02_DEST As String = "\\ggemg-fs02\evidencias emg\Portal_Proveedores"
Private Const PORTAL_ONEDRIVE_DEST As String = "" ' Opcional: ruta local OneDrive Evidencias EMG

' =============================================================================
' 1. Sincroniza padron Fleteros + prov_correos -> POST /suppliers/sync
' =============================================================================
Public Function PORTAL_SyncPadronFleteros() As Boolean
    On Error GoTo ErrHandler

    Dim db As DAO.Database
    Dim rsProv As DAO.Recordset
    Dim rsMail As DAO.Recordset
    Dim jsonItems As String
    Dim mailItems As String
    Dim firstProv As Boolean
    Dim firstMail As Boolean
    Dim supId As String
    Dim payload As String
    Dim respText As String
    Dim statusCode As Long

    Set db = CurrentDb
    Set rsProv = db.OpenRecordset("SELECT * FROM Fleteros", dbOpenSnapshot)

    jsonItems = ""
    firstProv = True

    Do While Not rsProv.EOF
        supId = Nz(rsProv!Id, "")
        If Len(Trim(supId)) > 0 Then
            ' Recolectar correos autorizados desde prov_correos
            mailItems = ""
            firstMail = True
            Set rsMail = db.OpenRecordset( _
                "SELECT Correo FROM prov_correos WHERE id_proveedor = '" & Replace(supId, "'", "''") & "'", _
                dbOpenSnapshot)
            Do While Not rsMail.EOF
                If Len(Trim(Nz(rsMail!Correo, ""))) > 0 Then
                    If Not firstMail Then mailItems = mailItems & ","
                    mailItems = mailItems & """" & JsonEscape(Trim(rsMail!Correo)) & """"
                    firstMail = False
                End If
                rsMail.MoveNext
            Loop
            rsMail.Close
            Set rsMail = Nothing

            If Not firstProv Then jsonItems = jsonItems & ","
            jsonItems = jsonItems & "{" & _
                """supplierId"":""" & JsonEscape(supId) & """," & _
                """name"":""" & JsonEscape(Nz(rsProv!Nombre, "")) & """," & _
                """commercialName"":""" & JsonEscape(Nz(rsProv!NombreComercial, Nz(rsProv!Nombre, ""))) & """," & _
                """rfc"":""" & JsonEscape(Nz(rsProv!RFC, "")) & """," & _
                """active"":" & IIf(Nz(rsProv!Activo, True), "true", "false") & "," & _
                """sinRetencion"":" & IIf(Nz(rsProv!SinRetencion, False), "true", "false") & "," & _
                """generaCcp"":" & IIf(Nz(rsProv!GeneraCCP, True), "true", "false") & "," & _
                """authorizedEmails"":[" & mailItems & "]" & _
            "}"
            firstProv = False
        End If
        rsProv.MoveNext
    Loop

    rsProv.Close
    Set rsProv = Nothing
    Set db = Nothing

    payload = "{""suppliers"":[" & jsonItems & "]}"
    statusCode = HttpRequest("POST", "/api/v1/integration/suppliers/sync", payload, respText)

    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_SyncPadronFleteros = True
    Else
        MsgBox "Error sincronizando padron de fleteros (" & statusCode & "): " & vbCrLf & respText, vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncPadronFleteros = False
    End If
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rsMail Is Nothing Then rsMail.Close
    If Not rsProv Is Nothing Then rsProv.Close
    MsgBox "PORTAL_SyncPadronFleteros error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncPadronFleteros = False
End Function

' =============================================================================
' 1b. Sincroniza padron ordencargas -> POST /ordencargas/sync
' =============================================================================
Public Function PORTAL_SyncOrdenesCarga(Optional ByVal diasAtras As Long = 120) As Boolean
    On Error GoTo ErrHandler

    Dim db As DAO.Database
    Dim rs As DAO.Recordset
    Dim sql As String
    Dim jsonItems As String
    Dim firstItem As Boolean
    Dim ocId As String
    Dim payload As String
    Dim respText As String
    Dim statusCode As Long

    Set db = CurrentDb
    sql = "SELECT ID, [transp_razsoc:Id Proveedor] AS supplierId, estatus, contrarecibo, " & _
          "fecha_carga, [destino:n_destin] AS destino, placa_trailer, tipoUnidad " & _
          "FROM ordencargas " & _
          "WHERE fecha_carga >= DateAdd('d', -" & CStr(diasAtras) & ", Date()) OR Nz(contrarecibo, '') = ''"

    Set rs = db.OpenRecordset(sql, dbOpenSnapshot)

    jsonItems = ""
    firstItem = True

    Do While Not rs.EOF
        ocId = Trim(CStr(Nz(rs!ID, "")))
        If Len(ocId) > 0 Then
            If Not firstItem Then jsonItems = jsonItems & ","
            jsonItems = jsonItems & "{" & _
                """ordenCargaId"":""" & JsonEscape(ocId) & """," & _
                """supplierId"":""" & JsonEscape(Trim(CStr(Nz(rs!supplierId, "")))) & """," & _
                """estatus"":""" & JsonEscape(Trim(CStr(Nz(rs!estatus, "Activado")))) & """," & _
                """contrarecibo"":""" & JsonEscape(Trim(CStr(Nz(rs!contrarecibo, "")))) & """," & _
                """fechaCarga"":""" & FormatDateIso(rs!fecha_carga) & """," & _
                """destino"":""" & JsonEscape(Trim(CStr(Nz(rs!destino, "")))) & """," & _
                """placaTrailer"":""" & JsonEscape(Trim(CStr(Nz(rs!placa_trailer, "")))) & """," & _
                """tipoUnidad"":""" & JsonEscape(Trim(CStr(Nz(rs!tipoUnidad, "")))) & """" & _
            "}"
            firstItem = False
        End If
        rs.MoveNext
    Loop

    rs.Close
    Set rs = Nothing
    Set db = Nothing

    payload = "{""items"":[" & jsonItems & "]}"
    statusCode = HttpRequest("POST", "/api/v1/integration/ordencargas/sync", payload, respText)

    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_SyncOrdenesCarga = True
    Else
        MsgBox "Error sincronizando ordencargas (" & statusCode & "): " & vbCrLf & respText, vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncOrdenesCarga = False
    End If
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rs Is Nothing Then rs.Close
    MsgBox "PORTAL_SyncOrdenesCarga error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncOrdenesCarga = False
End Function

' =============================================================================
' 2. Consulta solicitudes CR pendientes -> GET /cr-requests?pendingSync=true
'    Devuelve el JSON recibido para insertar/mapear en:
'    Solicita_tu_contrarrecibo_Respuestas
'      [Numero orden de carga]
'      [Numero de remisión]
'      [Remisiones adicionales (Opcional)]
'      [correo para tus CR]
'      [Agrega comentarios]
'      [Evidencia OneDrive]
'      Estatus
'      [dbremision:contrarecibo]
' =============================================================================
Public Function PORTAL_ImportarSolicitudesCR() As String
    On Error GoTo ErrHandler

    Dim respText As String
    Dim statusCode As Long

    statusCode = HttpRequest("GET", "/api/v1/integration/cr-requests?pendingSync=true", "", respText)

    If statusCode >= 200 And statusCode < 300 Then
        ' NOTA: Parsear respText con ScriptControl / VBA-JSON y ejecutar INSERT INTO
        ' Solicita_tu_contrarrecibo_Respuestas mapeando los campos exactos indicados arriba.
        PORTAL_ImportarSolicitudesCR = respText
    Else
        MsgBox "Error consultando solicitudes CR (" & statusCode & "): " & vbCrLf & respText, vbExclamation, "Portal Proveedores EMG"
        PORTAL_ImportarSolicitudesCR = ""
    End If
    Exit Function

ErrHandler:
    MsgBox "PORTAL_ImportarSolicitudesCR error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_ImportarSolicitudesCR = ""
End Function

' =============================================================================
' 3. Notifica contrarrecibo asignado -> POST /cr-requests/:id/ack
' =============================================================================
Public Function PORTAL_NotificarCRAsignado( _
    ByVal portalRequestId As String, _
    ByVal estatus As String, _
    ByVal contrarecibo As String, _
    Optional ByVal comentarios As String = "", _
    Optional ByVal accessRecordId As String = "" _
) As Boolean
    On Error GoTo ErrHandler

    Dim payload As String
    Dim respText As String
    Dim statusCode As Long
    Dim endpoint As String

    endpoint = "/api/v1/integration/cr-requests/" & Trim(portalRequestId) & "/ack"
    payload = "{" & _
        """status"":""" & JsonEscape(IIf(Len(Trim(estatus)) > 0, estatus, "ASIGNADO")) & """," & _
        """contrareciboAsignado"":""" & JsonEscape(contrarecibo) & """," & _
        """accessRecordId"":""" & JsonEscape(accessRecordId) & """," & _
        """comments"":""" & JsonEscape(comentarios) & """" & _
    "}"

    statusCode = HttpRequest("POST", endpoint, payload, respText)

    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_NotificarCRAsignado = True
    Else
        MsgBox "Error notificando CR (" & statusCode & "): " & vbCrLf & respText, vbExclamation, "Portal Proveedores EMG"
        PORTAL_NotificarCRAsignado = False
    End If
    Exit Function

ErrHandler:
    MsgBox "PORTAL_NotificarCRAsignado error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_NotificarCRAsignado = False
End Function

' =============================================================================
' 4. Sincroniza quejas (prov_quejas) -> POST /complaints/sync
'    y consulta respuestas -> GET /complaints/responses
' =============================================================================
Public Function PORTAL_SyncQuejas() As String
    On Error GoTo ErrHandler

    Dim db As DAO.Database
    Dim rs As DAO.Recordset
    Dim jsonItems As String
    Dim firstItem As Boolean
    Dim payload As String
    Dim respSync As String
    Dim respGet As String
    Dim statusCode As Long

    Set db = CurrentDb
    Set rs = db.OpenRecordset("SELECT * FROM prov_quejas", dbOpenSnapshot)

    jsonItems = ""
    firstItem = True

    Do While Not rs.EOF
        If Not firstItem Then jsonItems = jsonItems & ","
        jsonItems = jsonItems & "{" & _
            """folio"":""" & JsonEscape(Nz(rs!folio, "")) & """," & _
            """id_proveedor"":""" & JsonEscape(Nz(rs!id_proveedor, "")) & """," & _
            """nombre_proveedor"":""" & JsonEscape(Nz(rs!nombre_proveedor, "")) & """," & _
            """fecha_incidente"":""" & FormatDateIso(rs!fecha_incidente) & """," & _
            """categoria"":""" & JsonEscape(Nz(rs!categoria, "")) & """," & _
            """subtipo_motivo"":""" & JsonEscape(Nz(rs!subtipo_motivo, "")) & """," & _
            """severidad"":""" & JsonEscape(Nz(rs!severidad, "")) & """," & _
            """puntos_penalizacion"":" & CStr(Nz(rs!puntos_penalizacion, 0)) & "," & _
            """id_orden"":""" & JsonEscape(Nz(rs!id_orden, "")) & """," & _
            """contrarecibo"":""" & JsonEscape(Nz(rs!contrarecibo, "")) & """," & _
            """remision"":""" & JsonEscape(Nz(rs!remision, "")) & """," & _
            """descripcion"":""" & JsonEscape(Nz(rs!descripcion, "")) & """," & _
            """fecha_compromiso"":""" & FormatDateIso(rs!fecha_compromiso) & """," & _
            """estatus"":""" & JsonEscape(Nz(rs!estatus, "")) & """," & _
            """causa_raiz"":""" & JsonEscape(Nz(rs!causa_raiz, "")) & """," & _
            """accion_correctiva"":""" & JsonEscape(Nz(rs!accion_correctiva, "")) & """" & _
        "}"
        firstItem = False
        rs.MoveNext
    Loop

    rs.Close
    Set rs = Nothing
    Set db = Nothing

    payload = "{""complaints"":[" & jsonItems & "]}"
    statusCode = HttpRequest("POST", "/api/v1/integration/complaints/sync", payload, respSync)

    If statusCode < 200 Or statusCode >= 300 Then
        MsgBox "Error enviando quejas (" & statusCode & "): " & vbCrLf & respSync, vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncQuejas = ""
        Exit Function
    End If

    statusCode = HttpRequest("GET", "/api/v1/integration/complaints/responses", "", respGet)
    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_SyncQuejas = respGet
    Else
        PORTAL_SyncQuejas = respSync
    End If
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rs Is Nothing Then rs.Close
    MsgBox "PORTAL_SyncQuejas error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncQuejas = ""
End Function

' =============================================================================
' 5. Consulta precapturas CFDI 4.0 -> GET /precapturas (c_facturas)
' =============================================================================
Public Function PORTAL_ConsultarPrecapturas() As String
    On Error GoTo ErrHandler

    Dim respText As String
    Dim statusCode As Long

    statusCode = HttpRequest("GET", "/api/v1/integration/precapturas", "", respText)

    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_ConsultarPrecapturas = respText
    Else
        MsgBox "Error consultando precapturas (" & statusCode & "): " & vbCrLf & respText, vbExclamation, "Portal Proveedores EMG"
        PORTAL_ConsultarPrecapturas = ""
    End If
    Exit Function

ErrHandler:
    MsgBox "PORTAL_ConsultarPrecapturas error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_ConsultarPrecapturas = ""
End Function

' =============================================================================
' 6. Ejecuta bridge/Sync_Drive_To_FS02.ps1 desde Access
' =============================================================================
Public Function PORTAL_EjecutarSyncFS02(Optional ByVal dryRun As Boolean = False) As Boolean
    On Error GoTo ErrHandler

    Dim wsh As Object
    Dim cmd As String
    Dim exitCode As Long

    cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & PORTAL_FS02_SCRIPT & """" & _
          " -BaseUrl """ & PORTAL_BASE_URL & """" & _
          " -ApiKey """ & PORTAL_API_KEY & """" & _
          " -DestRoot """ & PORTAL_FS02_DEST & """"

    If Len(PORTAL_HMAC_SECRET) > 0 Then
        cmd = cmd & " -HmacSecret """ & PORTAL_HMAC_SECRET & """"
    End If

    If Len(PORTAL_ONEDRIVE_DEST) > 0 Then
        cmd = cmd & " -OneDriveRoot """ & PORTAL_ONEDRIVE_DEST & """"
    End If

    If dryRun Then
        cmd = cmd & " -DryRun"
    End If

    Set wsh = CreateObject("WScript.Shell")
    ' 0 = ventana oculta, True = esperar a que termine
    exitCode = wsh.Run(cmd, 0, True)
    Set wsh = Nothing

    PORTAL_EjecutarSyncFS02 = (exitCode = 0)
    Exit Function

ErrHandler:
    MsgBox "PORTAL_EjecutarSyncFS02 error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_EjecutarSyncFS02 = False
End Function

' =============================================================================
' Helpers privados
' =============================================================================
Private Function HttpRequest( _
    ByVal method As String, _
    ByVal relativePath As String, _
    ByVal bodyText As String, _
    ByRef responseText As String _
) As Long
    Dim http As Object
    Dim fullUrl As String
    Dim sig As String

    fullUrl = PORTAL_BASE_URL & relativePath
    Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")

    http.Open method, fullUrl, False
    http.setTimeouts 5000, 10000, 30000, 60000
    http.setRequestHeader "X-EMG-API-Key", PORTAL_API_KEY

    If Len(PORTAL_HMAC_SECRET) > 0 Then
        sig = ComputeHmacSha256Hex(PORTAL_HMAC_SECRET, bodyText)
        If Len(sig) > 0 Then
            http.setRequestHeader "X-EMG-Signature", sig
        End If
    End If

    If UCase(method) = "POST" Or UCase(method) = "PATCH" Or UCase(method) = "PUT" Then
        http.setRequestHeader "Content-Type", "application/json; charset=utf-8"
        http.Send bodyText
    Else
        http.Send
    End If

    responseText = http.responseText
    HttpRequest = http.Status
    Set http = Nothing
End Function

Private Function ComputeHmacSha256Hex(ByVal secretKey As String, ByVal message As String) As String
    On Error GoTo Fallback
    Dim utf8 As Object
    Dim hmac As Object
    Dim keyBytes() As Byte
    Dim msgBytes() As Byte
    Dim hashBytes() As Byte
    Dim i As Long
    Dim hexOut As String

    Set utf8 = CreateObject("System.Text.UTF8Encoding")
    Set hmac = CreateObject("System.Security.Cryptography.HMACSHA256")
    keyBytes = utf8.GetBytes_4(secretKey)
    msgBytes = utf8.GetBytes_4(message)
    hmac.Key = keyBytes
    hashBytes = hmac.ComputeHash_2(msgBytes)

    hexOut = ""
    For i = LBound(hashBytes) To UBound(hashBytes)
        hexOut = hexOut & Right$("0" & LCase$(Hex$(hashBytes(i))), 2)
    Next i
    ComputeHmacSha256Hex = hexOut
    Exit Function

Fallback:
    ' Si .NET Framework COM no esta disponible en la maquina cliente,
    ' delegar la firma HMAC al script Sync_Drive_To_FS02.ps1 o desactivar
    ' INTEGRATION_REQUIRE_HMAC solo en intranet.
    ComputeHmacSha256Hex = ""
End Function

Private Function JsonEscape(ByVal textVal As String) As String
    Dim s As String
    s = CStr(textVal)
    s = Replace(s, "\", "\\")
    s = Replace(s, """", "\""")
    s = Replace(s, vbCrLf, "\n")
    s = Replace(s, vbCr, "\n")
    s = Replace(s, vbLf, "\n")
    s = Replace(s, vbTab, "\t")
    JsonEscape = s
End Function

Private Function FormatDateIso(ByVal dateVal As Variant) As String
    If IsNull(dateVal) Or Not IsDate(dateVal) Then
        FormatDateIso = ""
    Else
        FormatDateIso = Format$(CDate(dateVal), "yyyy-mm-dd")
    End If
End Function
