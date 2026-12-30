Attribute VB_Name = "modEMG_PortalBridge"
Option Compare Database
Option Explicit

' =============================================================================
' modEMG_PortalBridge
' Integracion Microsoft Access (Trafico EMG) <-> Portal de Proveedores EMG
' (https://contrarecibos-emg.cloud.run) SIN webhooks Premium de Power Automate.
'
' Configuracion dinamica (NO hardcodear secretos en el .accdb/.accde):
'   Tabla c_config_backoffice (clave en [Título], valor en [ValorTexto])
'   con fallback a variables de entorno de Windows:
'     - PORTAL_BASE_URL       / EMG_PORTAL_BASE_URL
'     - PORTAL_API_KEY        / EMG_PORTAL_API_KEY
'     - PORTAL_HMAC_SECRET    / EMG_PORTAL_HMAC_SECRET
'     - PORTAL_FS02_DEST      (default: \\ggemg-fs02\evidencias emg\Portal_Proveedores)
'     - PORTAL_ONEDRIVE_DEST  (opcional)
'
' Transporte HTTP: MSXML2.ServerXMLHTTP.6.0
' Autenticacion:   X-EMG-API-Key + X-EMG-Signature (HMAC-SHA256) + X-EMG-Timestamp
' =============================================================================

Private Const DEFAULT_PORTAL_URL As String = "https://contrarecibos-emg.cloud.run"
Private Const DEFAULT_FS02_SCRIPT As String = "C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\bridge\Sync_Drive_To_FS02.ps1"
Private Const DEFAULT_FS02_DEST As String = "\\ggemg-fs02\evidencias emg\Portal_Proveedores"
Private gLastHttpErr As String

' =============================================================================
' Configuracion dinamica
' =============================================================================
Public Function PORTAL_GetConfig(ByVal clave As String, Optional ByVal envName As String = "", Optional ByVal defaultVal As String = "") As String
    On Error GoTo FallbackEnv
    Dim db As DAO.Database
    Dim rs As DAO.Recordset
    Dim cfgVal As String

    Set db = CurrentDb
    Set rs = db.OpenRecordset( _
        "SELECT ValorTexto FROM c_config_backoffice WHERE [Título] = '" & Replace(clave, "'", "''") & "'", _
        dbOpenSnapshot)
    If Not rs.EOF Then
        cfgVal = Trim$(CStr(Nz(rs!ValorTexto, "")))
    End If
    rs.Close
    Set rs = Nothing
    Set db = Nothing

    If Len(cfgVal) > 0 Then
        PORTAL_GetConfig = cfgVal
        Exit Function
    End If

FallbackEnv:
    On Error Resume Next
    If Not rs Is Nothing Then rs.Close
    If Len(envName) > 0 Then
        cfgVal = Trim$(Environ$(envName))
    End If
    If Len(cfgVal) > 0 Then
        PORTAL_GetConfig = cfgVal
    Else
        PORTAL_GetConfig = defaultVal
    End If
End Function

Public Function PORTAL_EstaConfigurado() As Boolean
    Dim apiKey As String
    apiKey = PORTAL_GetConfig("PORTAL_API_KEY", "EMG_PORTAL_API_KEY", "")
    PORTAL_EstaConfigurado = (Len(apiKey) > 0 And apiKey <> "REEMPLAZAR_INTEGRATION_API_KEY")
End Function

' =============================================================================
' 0. Orquestador llamado desde el boton de Bajar/Sincronizar Evidencias
' =============================================================================
Public Function PORTAL_SincronizarDesdeBotonEvidencias(Optional ByVal silencioso As Boolean = True) As String
    On Error GoTo ErrOrq

    Dim okProv As Boolean
    Dim okOC As Boolean
    Dim nCR As Long
    Dim okFS02 As Boolean
    Dim resumen As String
    Dim fs02Dir As String
    Dim errProv As String, errOC As String, errCR As String

    If Not PORTAL_EstaConfigurado() Then
        PORTAL_SincronizarDesdeBotonEvidencias = "Portal Web: pendiente de configurar PORTAL_API_KEY (en c_config_backoffice o variable de entorno)."
        Exit Function
    End If

    ' 1) Empujar padron Fleteros + prov_correos
    gLastHttpErr = ""
    okProv = PORTAL_SyncPadronFleteros(True)
    errProv = gLastHttpErr

    ' 2) Empujar padron ordencargas (ultimos 60 dias, en lotes de 500)
    gLastHttpErr = ""
    okOC = PORTAL_SyncOrdenesCarga(60, True)
    errOC = gLastHttpErr

    ' 3) Importar nuevas solicitudes CR del portal -> Solicita_tu_contrarrecibo_Respuestas
    gLastHttpErr = ""
    nCR = PORTAL_ImportarSolicitudesCR(True)
    errCR = gLastHttpErr

    ' 4) Bajar PDFs/XMLs pendientes a \\ggemg-fs02 (segundo plano, sin bloquear UI)
    fs02Dir = PORTAL_GetConfig("PORTAL_FS02_DEST", "EMG_PORTAL_FS02_DEST", DEFAULT_FS02_DEST)
    If Len(Dir$(DEFAULT_FS02_SCRIPT)) > 0 And FolderExists(fs02Dir) Then
        okFS02 = PORTAL_EjecutarSyncFS02(False, True)
    Else
        okFS02 = False
    End If

    resumen = "Portal Web:" & _
              " Fleteros=" & IIf(okProv, "OK", "ERR" & IIf(Len(errProv) > 0, "(" & errProv & ")", "")) & _
              " | OC=" & IIf(okOC, "OK", "ERR" & IIf(Len(errOC) > 0, "(" & errOC & ")", "")) & _
              " | Nuevas CR=" & IIf(nCR >= 0, CStr(nCR), "ERR" & IIf(Len(errCR) > 0, "(" & errCR & ")", "")) & _
              " | FS02=" & IIf(okFS02, "en 2do plano", "omitido/sin red")

    PORTAL_SincronizarDesdeBotonEvidencias = resumen
    If Not silencioso Then MsgBox resumen, vbInformation, "Portal Proveedores EMG"
    Exit Function

ErrOrq:
    PORTAL_SincronizarDesdeBotonEvidencias = "Portal Web: error (" & Err.Description & ")"
End Function

' =============================================================================
' 1. Sincroniza padron Fleteros + prov_correos -> POST /suppliers/sync
' =============================================================================
Public Function PORTAL_SyncPadronFleteros(Optional ByVal silencioso As Boolean = False) As Boolean
    On Error GoTo ErrHandler

    Dim db As DAO.Database
    Dim rsProv As DAO.Recordset
    Dim rsMail As DAO.Recordset
    Dim mailByFletero As Object
    Dim arrProv() As String
    Dim nProv As Long
    Dim mailDict As Object
    Dim arrMail() As String
    Dim nMail As Long
    Dim mailItems As String
    Dim supId As String
    Dim fleteroId As Long
    Dim activo As Boolean
    Dim payload As String
    Dim respText As String
    Dim statusCode As Long
    Dim k As Variant
    Dim fKey As String

    If Not PORTAL_EstaConfigurado() Then
        If Not silencioso Then MsgBox "Falta configurar PORTAL_API_KEY en c_config_backoffice o variable de entorno.", vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncPadronFleteros = False
        Exit Function
    End If

    Set db = CurrentDb

    ' 1 sola consulta para prov_correos (elimina consultas N+1)
    Set mailByFletero = CreateObject("Scripting.Dictionary")
    Set rsMail = db.OpenRecordset("SELECT id_fletero, correo, activo FROM prov_correos", dbOpenSnapshot)
    Do While Not rsMail.EOF
        If CBool(Nz(rsMail!activo, True)) Then
            fleteroId = CLng(Nz(rsMail!id_fletero, 0))
            If fleteroId > 0 Then
                fKey = CStr(fleteroId)
                If Not mailByFletero.Exists(fKey) Then
                    Set mailByFletero(fKey) = CreateObject("Scripting.Dictionary")
                End If
                AgregarCorreosADict mailByFletero(fKey), CStr(Nz(rsMail!correo, ""))
            End If
        End If
        rsMail.MoveNext
    Loop
    rsMail.Close
    Set rsMail = Nothing

    Set rsProv = db.OpenRecordset("SELECT * FROM Fleteros", dbOpenSnapshot)
    nProv = 0

    Do While Not rsProv.EOF
        supId = Trim$(CStr(Nz(rsProv![Id Proveedor], "")))
        If Len(supId) > 0 Then
            fleteroId = CLng(Nz(rsProv!Id, 0))
            activo = (Not CBool(Nz(rsProv!obsoleto, False))) And (Not CBool(Nz(rsProv!is_cancel, False)))

            Set mailDict = CreateObject("Scripting.Dictionary")
            AgregarCorreosADict mailDict, CStr(Nz(rsProv!Correos, ""))
            AgregarCorreosADict mailDict, CStr(Nz(rsProv!mailOperacion, ""))
            AgregarCorreosADict mailDict, CStr(Nz(rsProv!mailDireccion, ""))
            AgregarCorreosADict mailDict, CStr(Nz(rsProv!Facturacion, ""))

            fKey = CStr(fleteroId)
            If fleteroId > 0 And mailByFletero.Exists(fKey) Then
                For Each k In mailByFletero(fKey).Keys
                    If Not mailDict.Exists(CStr(k)) Then mailDict(CStr(k)) = True
                Next k
            End If

            mailItems = ""
            If mailDict.Count > 0 Then
                ReDim arrMail(0 To mailDict.Count - 1)
                nMail = 0
                For Each k In mailDict.Keys
                    arrMail(nMail) = """" & JsonEscape(CStr(k)) & """"
                    nMail = nMail + 1
                Next k
                mailItems = Join(arrMail, ",")
            End If

            ReDim Preserve arrProv(0 To nProv)
            arrProv(nProv) = "{" & _
                """supplierId"":""" & JsonEscape(supId) & """," & _
                """name"":""" & JsonEscape(Trim$(CStr(Nz(rsProv![Nombre Transportista], supId)))) & """," & _
                """commercialName"":""" & JsonEscape(Trim$(CStr(Nz(rsProv!n_comercial, Nz(rsProv![Nombre Transportista], supId))))) & """," & _
                """rfc"":""""," & _
                """active"":" & IIf(activo, "true", "false") & "," & _
                """sinRetencion"":" & IIf(CBool(Nz(rsProv!sinRetencion, False)), "true", "false") & "," & _
                """generaCcp"":" & IIf(CBool(Nz(rsProv!genera_ccp, True)), "true", "false") & "," & _
                """authorizedEmails"":[" & mailItems & "]" & _
            "}"
            nProv = nProv + 1
            If (nProv Mod 50) = 0 Then DoEvents
        End If
        rsProv.MoveNext
    Loop

    rsProv.Close
    Set rsProv = Nothing
    Set db = Nothing

    If nProv = 0 Then
        PORTAL_SyncPadronFleteros = True
        Exit Function
    End If

    payload = "{""suppliers"":[" & Join(arrProv, ",") & "]}"
    statusCode = HttpRequest("POST", "/api/v1/integration/suppliers/sync", payload, respText)

    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_SyncPadronFleteros = True
    Else
        If Not silencioso Then MsgBox "Error sincronizando padron de fleteros (" & statusCode & "): " & vbCrLf & Left$(respText, 400), vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncPadronFleteros = False
    End If
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rsMail Is Nothing Then rsMail.Close
    If Not rsProv Is Nothing Then rsProv.Close
    If Not silencioso Then MsgBox "PORTAL_SyncPadronFleteros error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncPadronFleteros = False
End Function

' =============================================================================
' 1b. Sincroniza padron ordencargas -> POST /ordencargas/sync (lotes de 500, O(N))
' =============================================================================
Public Function PORTAL_SyncOrdenesCarga(Optional ByVal diasAtras As Long = 60, Optional ByVal silencioso As Boolean = False) As Boolean
    On Error GoTo ErrHandler

    Const BATCH_SIZE As Long = 500
    Dim db As DAO.Database
    Dim rs As DAO.Recordset
    Dim sql As String
    Dim arrBatch() As String
    Dim nBatch As Long
    Dim ocId As String
    Dim supId As String
    Dim payload As String
    Dim respText As String
    Dim statusCode As Long
    Dim allOk As Boolean

    If Not PORTAL_EstaConfigurado() Then
        If Not silencioso Then MsgBox "Falta configurar PORTAL_API_KEY en c_config_backoffice o variable de entorno.", vbExclamation, "Portal Proveedores EMG"
        PORTAL_SyncOrdenesCarga = False
        Exit Function
    End If

    Set db = CurrentDb
    sql = "SELECT ID, [transp_razsoc:Id Proveedor] AS supplierId, estatus, contrarecibo, " & _
          "fecha_carga, [destino:n_destin] AS destino, placa_trailer, tipoUnidad " & _
          "FROM ordencargas " & _
          "WHERE fecha_carga >= DateAdd('d', -" & CStr(diasAtras) & ", Date())"

    Set rs = db.OpenRecordset(sql, dbOpenSnapshot)

    ReDim arrBatch(0 To BATCH_SIZE - 1)
    nBatch = 0
    allOk = True

    Do While Not rs.EOF
        ocId = Trim$(CStr(Nz(rs!ID, "")))
        supId = Trim$(CStr(Nz(rs!supplierId, "")))
        If Len(ocId) > 0 And Len(supId) > 0 Then
            arrBatch(nBatch) = "{" & _
                """ordenCargaId"":""" & JsonEscape(ocId) & """," & _
                """supplierId"":""" & JsonEscape(supId) & """," & _
                """estatus"":""" & JsonEscape(Trim$(CStr(Nz(rs!estatus, "Activado")))) & """," & _
                """contrarecibo"":""" & JsonEscape(Trim$(CStr(Nz(rs!contrarecibo, "")))) & """," & _
                """fechaCarga"":""" & FormatDateIso(rs!fecha_carga) & """," & _
                """destino"":""" & JsonEscape(Trim$(CStr(Nz(rs!destino, "")))) & """," & _
                """placaTrailer"":""" & JsonEscape(Trim$(CStr(Nz(rs!placa_trailer, "")))) & """," & _
                """tipoUnidad"":""" & JsonEscape(Trim$(CStr(Nz(rs!tipoUnidad, "")))) & """" & _
            "}"
            nBatch = nBatch + 1

            If nBatch >= BATCH_SIZE Then
                payload = "{""items"":[" & Join(arrBatch, ",") & "]}"
                statusCode = HttpRequest("POST", "/api/v1/integration/ordencargas/sync", payload, respText)
                If statusCode < 200 Or statusCode >= 300 Then
                    allOk = False
                    If Not silencioso Then MsgBox "Error sincronizando lote ordencargas (" & statusCode & "): " & vbCrLf & Left$(respText, 400), vbExclamation, "Portal Proveedores EMG"
                    Exit Do
                End If
                nBatch = 0
                DoEvents
            End If
        End If
        rs.MoveNext
    Loop

    If allOk And nBatch > 0 Then
        ReDim Preserve arrBatch(0 To nBatch - 1)
        payload = "{""items"":[" & Join(arrBatch, ",") & "]}"
        statusCode = HttpRequest("POST", "/api/v1/integration/ordencargas/sync", payload, respText)
        If statusCode < 200 Or statusCode >= 300 Then
            allOk = False
            If Not silencioso Then MsgBox "Error sincronizando lote final ordencargas (" & statusCode & "): " & vbCrLf & Left$(respText, 400), vbExclamation, "Portal Proveedores EMG"
        End If
    End If

    rs.Close
    Set rs = Nothing
    Set db = Nothing

    PORTAL_SyncOrdenesCarga = allOk
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rs Is Nothing Then rs.Close
    If Not silencioso Then MsgBox "PORTAL_SyncOrdenesCarga error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncOrdenesCarga = False
End Function

' =============================================================================
' 2. Importa solicitudes CR pendientes -> Solicita_tu_contrarrecibo_Respuestas
'    Evita duplicados por [Numero orden de carga] + [Numero de remisión].
'    Devuelve cantidad importada (>= 0) o -1 si hubo error.
' =============================================================================
Public Function PORTAL_ImportarSolicitudesCR(Optional ByVal silencioso As Boolean = False) As Long
    On Error GoTo ErrHandler

    Dim respText As String
    Dim statusCode As Long
    Dim db As DAO.Database
    Dim rsEx As DAO.Recordset
    Dim rsIns As DAO.Recordset
    Dim dicEx As Object
    Dim arrObjs As Collection
    Dim objStr As Variant
    Dim oc As String, remP As String, remAdic As String, correo As String, com As String, k As String
    Dim nIns As Long
    Dim eviName As String

    If Not PORTAL_EstaConfigurado() Then
        PORTAL_ImportarSolicitudesCR = 0
        Exit Function
    End If

    statusCode = HttpRequest("GET", "/api/v1/integration/cr-requests?pendingSync=true", "", respText)
    If statusCode < 200 Or statusCode >= 300 Then
        If Not silencioso Then MsgBox "Error consultando solicitudes CR (" & statusCode & "): " & vbCrLf & Left$(respText, 400), vbExclamation, "Portal Proveedores EMG"
        PORTAL_ImportarSolicitudesCR = -1
        Exit Function
    End If

    Set arrObjs = ExtraerObjetosJson(respText, "items")
    If arrObjs Is Nothing Or arrObjs.Count = 0 Then
        PORTAL_ImportarSolicitudesCR = 0
        Exit Function
    End If

    Set db = CurrentDb
    Set dicEx = CreateObject("Scripting.Dictionary")
    Set rsEx = db.OpenRecordset( _
        "SELECT [Numero orden de carga] AS oc, [Numero de remisión] AS rem FROM Solicita_tu_contrarrecibo_Respuestas", _
        dbOpenSnapshot)
    Do While Not rsEx.EOF
        k = Trim$(CStr(Nz(rsEx!oc, ""))) & "|" & Trim$(CStr(Nz(rsEx!rem, "")))
        If k <> "|" Then dicEx(LCase$(k)) = True
        rsEx.MoveNext
    Loop
    rsEx.Close

    Set rsIns = db.OpenRecordset("SELECT * FROM Solicita_tu_contrarrecibo_Respuestas WHERE 1=0", dbOpenDynaset)
    For Each objStr In arrObjs
        oc = JsonGetString(CStr(objStr), "ordenCarga")
        remP = JsonGetString(CStr(objStr), "remisionPrincipal")
        remAdic = JsonGetStringArrayAsCsv(CStr(objStr), "remisionesAdicionales")
        correo = JsonGetString(CStr(objStr), "correoCR")
        com = JsonGetString(CStr(objStr), "comentarios")
        eviName = JsonGetString(CStr(objStr), "evidenceFileName")

        If Len(oc) > 0 And Len(remP) > 0 Then
            k = LCase$(Trim$(oc) & "|" & Trim$(remP))
            If Not dicEx.Exists(k) Then
                rsIns.AddNew
                rsIns![Marca temporal] = Now()
                rsIns![correo para tus CR] = Left$(correo, 255)
                rsIns![Numero orden de carga] = Left$(oc, 255)
                rsIns![Numero de remisión] = Left$(remP, 255)
                If Len(remAdic) > 0 Then rsIns![Remisiones adicionales (Opcional)] = Left$(remAdic, 255)
                rsIns![Agrega comentarios] = Left$(com & IIf(Len(eviName) > 0, " [PDF: " & eviName & "]", ""), 255)
                rsIns!Estatus = "Pendiente"
                rsIns.Update
                dicEx(k) = True
                nIns = nIns + 1
            End If
        End If
    Next objStr
    rsIns.Close
    Set rsIns = Nothing
    Set db = Nothing

    If Not silencioso Then
        MsgBox "Solicitudes CR importadas desde Portal Web: " & nIns, vbInformation, "Portal Proveedores EMG"
    End If
    PORTAL_ImportarSolicitudesCR = nIns
    Exit Function

ErrHandler:
    On Error Resume Next
    If Not rsEx Is Nothing Then rsEx.Close
    If Not rsIns Is Nothing Then rsIns.Close
    If Not silencioso Then MsgBox "PORTAL_ImportarSolicitudesCR error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_ImportarSolicitudesCR = -1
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

    endpoint = "/api/v1/integration/cr-requests/" & Trim$(portalRequestId) & "/ack"
    payload = "{" & _
        """status"":""" & JsonEscape(IIf(Len(Trim$(estatus)) > 0, estatus, "ASIGNADO")) & """," & _
        """contrareciboAsignado"":""" & JsonEscape(contrarecibo) & """," & _
        """accessRecordId"":""" & JsonEscape(accessRecordId) & """," & _
        """comments"":""" & JsonEscape(comentarios) & """" & _
    "}"

    statusCode = HttpRequest("POST", endpoint, payload, respText)
    PORTAL_NotificarCRAsignado = (statusCode >= 200 And statusCode < 300)
    Exit Function

ErrHandler:
    PORTAL_NotificarCRAsignado = False
End Function

' =============================================================================
' 4. Sincroniza quejas (prov_quejas) -> POST /complaints/sync
' =============================================================================
Public Function PORTAL_SyncQuejas(Optional ByVal silencioso As Boolean = False) As String
    On Error GoTo ErrHandler

    Dim db As DAO.Database
    Dim rs As DAO.Recordset
    Dim jsonItems As String
    Dim firstItem As Boolean
    Dim payload As String
    Dim respSync As String
    Dim respGet As String
    Dim statusCode As Long

    If Not PORTAL_EstaConfigurado() Then
        PORTAL_SyncQuejas = ""
        Exit Function
    End If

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
        If Not silencioso Then MsgBox "Error enviando quejas (" & statusCode & "): " & Left$(respSync, 400), vbExclamation, "Portal Proveedores EMG"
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
    If Not silencioso Then MsgBox "PORTAL_SyncQuejas error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_SyncQuejas = ""
End Function

' =============================================================================
' 5. Consulta precapturas CFDI 4.0 -> GET /precapturas (c_facturas)
' =============================================================================
Public Function PORTAL_ConsultarPrecapturas() As String
    On Error GoTo ErrHandler
    Dim respText As String
    Dim statusCode As Long

    If Not PORTAL_EstaConfigurado() Then
        PORTAL_ConsultarPrecapturas = ""
        Exit Function
    End If

    statusCode = HttpRequest("GET", "/api/v1/integration/precapturas", "", respText)
    If statusCode >= 200 And statusCode < 300 Then
        PORTAL_ConsultarPrecapturas = respText
    Else
        PORTAL_ConsultarPrecapturas = ""
    End If
    Exit Function

ErrHandler:
    PORTAL_ConsultarPrecapturas = ""
End Function

' =============================================================================
' 6. Ejecuta bridge/Sync_Drive_To_FS02.ps1 desde Access
' =============================================================================
Public Function PORTAL_EjecutarSyncFS02(Optional ByVal dryRun As Boolean = False, Optional ByVal silencioso As Boolean = True) As Boolean
    On Error GoTo ErrHandler

    Dim wsh As Object
    Dim cmd As String
    Dim exitCode As Long
    Dim baseUrl As String, apiKey As String, hmacSecret As String, fs02Dest As String, odDest As String

    baseUrl = PORTAL_GetConfig("PORTAL_BASE_URL", "EMG_PORTAL_BASE_URL", DEFAULT_PORTAL_URL)
    apiKey = PORTAL_GetConfig("PORTAL_API_KEY", "EMG_PORTAL_API_KEY", "")
    hmacSecret = PORTAL_GetConfig("PORTAL_HMAC_SECRET", "EMG_PORTAL_HMAC_SECRET", "")
    fs02Dest = PORTAL_GetConfig("PORTAL_FS02_DEST", "EMG_PORTAL_FS02_DEST", DEFAULT_FS02_DEST)
    odDest = PORTAL_GetConfig("PORTAL_ONEDRIVE_DEST", "EMG_PORTAL_ONEDRIVE_DEST", "")

    If Len(apiKey) = 0 Then
        PORTAL_EjecutarSyncFS02 = False
        Exit Function
    End If

    cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & DEFAULT_FS02_SCRIPT & """" & _
          " -BaseUrl """ & baseUrl & """" & _
          " -ApiKey """ & apiKey & """" & _
          " -DestRoot """ & fs02Dest & """"

    If Len(hmacSecret) > 0 Then cmd = cmd & " -HmacSecret """ & hmacSecret & """"
    If Len(odDest) > 0 Then cmd = cmd & " -OneDriveRoot """ & odDest & """"
    If dryRun Then cmd = cmd & " -DryRun"

    Set wsh = CreateObject("WScript.Shell")
    ' Cuando silencioso=True corre en segundo plano para no bloquear Access
    exitCode = wsh.Run(cmd, 0, Not silencioso)
    Set wsh = Nothing

    PORTAL_EjecutarSyncFS02 = (silencioso Or exitCode = 0)
    Exit Function

ErrHandler:
    If Not silencioso Then MsgBox "PORTAL_EjecutarSyncFS02 error " & Err.Number & ": " & Err.Description, vbCritical, "Portal Proveedores EMG"
    PORTAL_EjecutarSyncFS02 = False
End Function

' =============================================================================
' Helpers privados (HTTP, HMAC, JSON minimo en VBA puro)
' =============================================================================
Private Function HttpRequest( _
    ByVal method As String, _
    ByVal relativePath As String, _
    ByVal bodyText As String, _
    ByRef responseText As String _
) As Long
    On Error GoTo ErrHttp
    Const HTTP_HELPER As String = "C:\DEVOPS\TEST EDIT\Portal_Proveedores_EMG\bridge\Portal_Http.ps1"
    Dim baseUrl As String
    Dim apiKey As String
    Dim hmacSecret As String
    Dim fullUrl As String
    Dim tmpDir As String
    Dim bodyFile As String
    Dim outFile As String
    Dim statusFile As String
    Dim cmd As String
    Dim wsh As Object
    Dim statusStr As String

    gLastHttpErr = ""
    baseUrl = PORTAL_GetConfig("PORTAL_BASE_URL", "EMG_PORTAL_BASE_URL", DEFAULT_PORTAL_URL)
    apiKey = PORTAL_GetConfig("PORTAL_API_KEY", "EMG_PORTAL_API_KEY", "")
    hmacSecret = PORTAL_GetConfig("PORTAL_HMAC_SECRET", "EMG_PORTAL_HMAC_SECRET", "")

    If Right$(baseUrl, 1) = "/" Then baseUrl = Left$(baseUrl, Len(baseUrl) - 1)
    fullUrl = baseUrl & relativePath

    tmpDir = Environ$("TEMP")
    bodyFile = tmpDir & "\emg_portal_body.json"
    outFile = tmpDir & "\emg_portal_resp.json"
    statusFile = tmpDir & "\emg_portal_status.txt"

    On Error Resume Next
    If Len(Dir$(outFile)) > 0 Then Kill outFile
    If Len(Dir$(statusFile)) > 0 Then Kill statusFile
    If Len(Dir$(bodyFile)) > 0 Then Kill bodyFile
    On Error GoTo ErrHttp

    If UCase$(method) = "POST" Or UCase$(method) = "PATCH" Or UCase$(method) = "PUT" Then
        WriteUtf8NoBom bodyFile, bodyText
    Else
        bodyFile = ""
    End If

    cmd = "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & HTTP_HELPER & """" & _
          " -Method """ & UCase$(method) & """" & _
          " -Url """ & fullUrl & """" & _
          " -ApiKey """ & apiKey & """" & _
          " -OutFile """ & outFile & """" & _
          " -StatusFile """ & statusFile & """"

    If Len(hmacSecret) > 0 Then cmd = cmd & " -HmacSecret """ & hmacSecret & """"
    If Len(bodyFile) > 0 Then cmd = cmd & " -BodyFile """ & bodyFile & """"

    Set wsh = CreateObject("WScript.Shell")
    wsh.Run cmd, 0, True
    Set wsh = Nothing

    responseText = ReadUtf8File(outFile)
    statusStr = Trim$(ReadUtf8File(statusFile))

    On Error Resume Next
    If Len(bodyFile) > 0 And Len(Dir$(bodyFile)) > 0 Then Kill bodyFile
    If Len(Dir$(outFile)) > 0 Then Kill outFile
    If Len(Dir$(statusFile)) > 0 Then Kill statusFile
    On Error GoTo ErrHttp

    If IsNumeric(statusStr) Then
        HttpRequest = CLng(statusStr)
    Else
        HttpRequest = 0
    End If

    If HttpRequest < 200 Or HttpRequest >= 300 Then
        gLastHttpErr = CStr(HttpRequest)
    End If
    Exit Function

ErrHttp:
    gLastHttpErr = "VBA:" & Err.Number
    HttpRequest = 0
End Function

Private Sub WriteUtf8NoBom(ByVal filePath As String, ByVal textVal As String)
    Dim stmText As Object, stmBin As Object
    Set stmText = CreateObject("ADODB.Stream")
    stmText.Type = 2 ' adTypeText
    stmText.Charset = "utf-8"
    stmText.Open
    stmText.WriteText textVal
    stmText.Position = 0
    stmText.Type = 1 ' adTypeBinary
    If stmText.Size >= 3 Then stmText.Position = 3

    Set stmBin = CreateObject("ADODB.Stream")
    stmBin.Type = 1
    stmBin.Open
    stmText.CopyTo stmBin
    stmBin.SaveToFile filePath, 2 ' adSaveCreateOverWrite
    stmBin.Close
    stmText.Close
    Set stmBin = Nothing
    Set stmText = Nothing
End Sub

Private Function ReadUtf8File(ByVal filePath As String) As String
    On Error GoTo EmptyRes
    If Len(Dir$(filePath)) = 0 Then Exit Function
    Dim stm As Object
    Set stm = CreateObject("ADODB.Stream")
    stm.Type = 2 ' adTypeText
    stm.Charset = "utf-8"
    stm.Open
    stm.LoadFromFile filePath
    ReadUtf8File = stm.ReadText
    stm.Close
    Set stm = Nothing
    Exit Function
EmptyRes:
    ReadUtf8File = ""
End Function

Private Sub AgregarCorreosADict(ByRef dict As Object, ByVal rawEmails As String)
    Dim parts() As String
    Dim i As Long
    Dim s As String
    If Len(Trim$(rawEmails)) = 0 Then Exit Sub
    s = Replace(Replace(Replace(rawEmails, ",", ";"), vbCrLf, ";"), vbLf, ";")
    parts = Split(s, ";")
    For i = LBound(parts) To UBound(parts)
        s = LCase$(Trim$(parts(i)))
        If InStr(1, s, "@", vbTextCompare) > 1 And Not dict.Exists(s) Then
            dict(s) = True
        End If
    Next i
End Sub

Private Function FolderExists(ByVal folderPath As String) As Boolean
    On Error GoTo NotFound
    Dim fso As Object
    Set fso = CreateObject("Scripting.FileSystemObject")
    FolderExists = fso.FolderExists(folderPath)
    Set fso = Nothing
    Exit Function
NotFound:
    FolderExists = False
End Function

Private Function ExtraerObjetosJson(ByVal jsonText As String, ByVal arrayKey As String) As Collection
    Dim col As New Collection
    Dim pos As Long, startArr As Long, i As Long
    Dim depth As Long, inQuoted As Boolean, esc As Boolean
    Dim ch As String, objStart As Long

    Set ExtraerObjetosJson = col
    pos = InStr(1, jsonText, """" & arrayKey & """", vbTextCompare)
    If pos = 0 Then Exit Function
    startArr = InStr(pos, jsonText, "[")
    If startArr = 0 Then Exit Function

    depth = 0
    inQuoted = False
    esc = False
    objStart = 0

    For i = startArr + 1 To Len(jsonText)
        ch = Mid$(jsonText, i, 1)
        If inQuoted Then
            If esc Then
                esc = False
            ElseIf ch = "\" Then
                esc = True
            ElseIf ch = """" Then
                inQuoted = False
            End If
        Else
            If ch = """" Then
                inQuoted = True
            ElseIf ch = "{" Then
                If depth = 0 Then objStart = i
                depth = depth + 1
            ElseIf ch = "}" Then
                depth = depth - 1
                If depth = 0 And objStart > 0 Then
                    col.Add Mid$(jsonText, objStart, i - objStart + 1)
                    objStart = 0
                End If
            ElseIf ch = "]" And depth = 0 Then
                Exit For
            End If
        End If
    Next i

    Set ExtraerObjetosJson = col
End Function

Private Function JsonGetString(ByVal objJson As String, ByVal key As String) As String
    Dim pos As Long, colonPos As Long, qStart As Long, i As Long
    Dim ch As String, esc As Boolean, res As String

    pos = InStr(1, objJson, """" & key & """", vbTextCompare)
    If pos = 0 Then Exit Function
    colonPos = InStr(pos + Len(key) + 2, objJson, ":")
    If colonPos = 0 Then Exit Function
    qStart = InStr(colonPos + 1, objJson, """")
    If qStart = 0 Then Exit Function
    ' Si antes de la comilla hay un null / { / [ / , devolvemos vacio
    If InStr(1, Trim$(Mid$(objJson, colonPos + 1, qStart - colonPos - 1)), "null", vbTextCompare) > 0 Then Exit Function
    If InStr(1, Mid$(objJson, colonPos + 1, qStart - colonPos - 1), ",") > 0 Then Exit Function

    esc = False
    res = ""
    For i = qStart + 1 To Len(objJson)
        ch = Mid$(objJson, i, 1)
        If esc Then
            Select Case ch
                Case "n": res = res & vbCrLf
                Case "r": res = res & ""
                Case "t": res = res & vbTab
                Case Else: res = res & ch
            End Select
            esc = False
        ElseIf ch = "\" Then
            esc = True
        ElseIf ch = """" Then
            Exit For
        Else
            res = res & ch
        End If
    Next i
    JsonGetString = res
End Function

Private Function JsonGetStringArrayAsCsv(ByVal objJson As String, ByVal key As String) As String
    Dim pos As Long, bStart As Long, bEnd As Long
    Dim inner As String, parts() As String, i As Long, s As String, outCsv As String

    pos = InStr(1, objJson, """" & key & """", vbTextCompare)
    If pos = 0 Then Exit Function
    bStart = InStr(pos, objJson, "[")
    If bStart = 0 Then Exit Function
    bEnd = InStr(bStart, objJson, "]")
    If bEnd = 0 Or bEnd <= bStart + 1 Then Exit Function

    inner = Mid$(objJson, bStart + 1, bEnd - bStart - 1)
    parts = Split(inner, ",")
    outCsv = ""
    For i = LBound(parts) To UBound(parts)
        s = Trim$(parts(i))
        If Left$(s, 1) = """" And Right$(s, 1) = """" And Len(s) >= 2 Then
            s = Mid$(s, 2, Len(s) - 2)
        End If
        If Len(s) > 0 Then
            If Len(outCsv) > 0 Then outCsv = outCsv & ", "
            outCsv = outCsv & s
        End If
    Next i
    JsonGetStringArrayAsCsv = outCsv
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
