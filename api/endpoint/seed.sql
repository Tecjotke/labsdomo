-- api/endpoint/seed.sql
-- Catálogo de las 12 misiones del Endpoint CTF (Sophos SCE Endpoint).
-- Validación por evidencia (capturas de pantalla) revisada por el instructor; no usa flags.
-- Total: 300 + 450 + 950 + 700 + 800 + 1000 = 4200 pts · ~240 min estimados.
-- Re-ejecutable: actualiza el contenido si la misión ya existe.

insert into public.ep_challenges
  (id, code, level, level_name, order_in_level, title, icon, color_token, description_md, tasks,
   hint_text, hint_cost, chapter_ref, flag_format_hint, base_points, penalty_per_wrong,
   estimated_minutes, unlock_after, is_final, enabled)
values
-- ── Nivel 1 · Despliegue y onboarding (300) ─────────────────────────────
('M01','01',1,'Despliegue y onboarding',1,
 'Despliega el agente y confirma que protege','download-cloud','stage-1',
 'Instala Sophos Endpoint en tu VM Windows del lab desde el tenant de Sophos Central y comprueba que el agente reporta sano y detecta una amenaza de prueba.',
 '["En Sophos Central, ve a Devices > Installers y descarga el instalador de Windows","Instala el agente en tu VM WIN-LAB y espera a que aparezca en Devices > Computers","Verifica que el equipo reporta estado de salud verde y los servicios en ejecución","Descarga el archivo de prueba EICAR (eicar.org) y confirma la detección","Captura: el equipo en Devices con salud verde + el evento EICAR en Logs & Reports > Events"]'::jsonb,
 'Si el equipo no aparece en Central, revisa que la VM tenga salida a internet por 443 y la hora sincronizada. EICAR es un archivo de prueba inofensivo: la detección aparece en segundos.',
 20,'SCE Endpoint · Mod. 1','Evidencia: 2 capturas',150,0,15,null,false,true),

('M02','02',1,'Despliegue y onboarding',2,
 'Grupo propio y política base aplicada','users','stage-1',
 'Organiza tu equipo en un grupo con tu código de participante, asígnale su propia política de Threat Protection y asegura el agente con Tamper Protection.',
 '["Crea el grupo de equipos LAB-<tu código> y mueve tu VM a ese grupo","Crea una política de Threat Protection nueva y asígnala solo a tu grupo","Confirma que Tamper Protection está activado para tu equipo","En la ficha del equipo, revisa la pestaña de políticas aplicadas","Captura: el grupo con tu equipo + la ficha del equipo mostrando tu política y Tamper Protection activo"]'::jsonb,
 'Las políticas se evalúan de arriba hacia abajo: si tu política queda por debajo de la Base Policy no gana. Ordénala y asígnala solo a tu grupo.',
 20,'SCE Endpoint · Mod. 1','Evidencia: 2 capturas',150,0,15,'M01',false,true),

-- ── Nivel 2 · Threat Protection (450) ───────────────────────────────────
('M03','03',2,'Threat Protection',1,
 'CryptoGuard frente a un cifrado simulado','shield','stage-2',
 'Endurece tu política de Threat Protection y comprueba que CryptoGuard detiene un cifrado masivo y restaura los archivos afectados.',
 '["En tu política, verifica activos: deep learning, AMSI, protección contra exploits y protección contra ransomware (CryptoGuard)","Copia la carpeta de documentos de prueba que entrega el instructor en C:\\LabDocs","Ejecuta el simulador de cifrado del instructor sobre C:\\LabDocs","Revisa el evento de CryptoGuard y confirma que los archivos volvieron a su estado original","Captura: la política con las protecciones activas + el evento de CryptoGuard + la carpeta con los archivos restaurados"]'::jsonb,
 'Ejecuta el simulador solo sobre C:\LabDocs y solo en tu VM. El evento queda en Events filtrando por tipo de detección de ransomware.',
 25,'SCE Endpoint · Mod. 2 y 3','Evidencia: 3 capturas',225,0,15,'M02',false,true),

('M04','04',2,'Threat Protection',2,
 'Controles de aplicación, periféricos y web','sliders-horizontal','stage-2',
 'Aplica controles a tu grupo y demuestra que cada uno bloquea lo que debe: una aplicación no autorizada, almacenamiento USB y una categoría web.',
 '["Crea una política de Application Control que bloquee una categoría indicada por el instructor","Crea una política de Peripheral Control que bloquee almacenamiento extraíble","Crea una política de Web Control que bloquee una categoría de sitios (p. ej. juegos de azar)","Prueba cada control desde tu VM y confirma el bloqueo","Captura: los tres eventos de bloqueo en Events"]'::jsonb,
 'Si la VM no tiene USB físico, usa el modo de monitorización de Peripheral Control con un dispositivo virtual o muestra la política aplicada. Pregunta al instructor qué aplicación de prueba usar.',
 25,'SCE Endpoint · Mod. 2','Evidencia: 3 capturas',225,0,15,'M03',false,true),

-- ── Nivel 3 · EDR / XDR · Detección (950) ───────────────────────────────
('M05','05',3,'EDR / XDR · Detección',1,
 'Root cause en un Threat Case','git-branch','stage-3',
 'El instructor detona una muestra simulada en tu VM. Abre el caso en el Threat Analysis Center y reconstruye la cadena completa hasta el punto de entrada.',
 '["Ve a Threat Analysis Center > Threat Cases y abre el caso de tu equipo","En el grafo, identifica el beacon (detección) y el root cause","Anota el proceso padre, la ruta del binario y su SHA-256","Identifica si hubo conexiones de red o archivos creados por la cadena","Captura: el grafo del caso con el root cause visible + el panel de detalle con el SHA-256","En notas: proceso raíz, SHA-256 y un resumen de 2 líneas de cómo entró"]'::jsonb,
 'El root cause no siempre es el binario detectado: sigue las flechas hacia atrás hasta el primer proceso que inició la cadena.',
 40,'SCE Endpoint · Mod. 4','Evidencia: 2 capturas + notas',300,0,20,'M04',false,true),

('M06','06',3,'EDR / XDR · Detección',2,
 'Live Discover: Office que lanza PowerShell','search-code','stage-3',
 'Caza en vivo con SQL sobre tus endpoints: encuentra procesos de PowerShell o cmd iniciados por Word, Excel o PowerPoint y el host donde ocurrió.',
 '["Ve a Threat Analysis Center > Live Discover y selecciona tus equipos","Escribe (o adapta) una consulta sobre sophos_process_journal que filtre hijos de winword.exe, excel.exe o powerpnt.exe","Limita la ventana de tiempo a las últimas 24 horas","Identifica el host, la línea de comandos y el SHA-256 del proceso sospechoso","Captura: la consulta y la tabla de resultados con el hit resaltado","En notas: host, proceso, línea de comandos"]'::jsonb,
 'Une sophos_process_journal consigo misma: el padre se obtiene con parentSophosPID = sophosPID. Filtra el processName del padre (winword.exe, excel.exe, powerpnt.exe) y usa time > strftime(''%s'',''now'',''-24 hours'').',
 45,'SCE Endpoint · Mod. 5','Evidencia: 1-2 capturas + notas',350,0,20,'M05',false,true),

('M07','07',3,'EDR / XDR · Detección',3,
 'Data Lake: alcance del IoC en toda la flota','database','stage-3',
 'Con el SHA-256 de M05, busca en el Data Lake si el mismo binario aparece en otros equipos, incluidos los que están apagados.',
 '["En Live Discover, cambia a una consulta de Data Lake","Consulta xdr_data filtrando por el SHA-256 obtenido en M05","Agrupa por meta_hostname y muestra la primera y última vez que se vio","Compara con el resultado de una consulta en vivo: ¿qué ve el Data Lake que el endpoint ya no?","Captura: la consulta de Data Lake y su resultado","En notas: cuántos equipos y cuáles"]'::jsonb,
 'Filtra también por query_name = ''running_processes_windows_sophos'' para quedarte solo con ejecuciones de procesos.',
 40,'SCE Endpoint · Mod. 5','Evidencia: 1-2 capturas + notas',300,0,20,'M06',false,true),

-- ── Nivel 4 · Caza activa y hunting (700) ───────────────────────────────
('M08','08',4,'Caza activa y hunting',1,
 'Aislamiento del host comprometido','heart-pulse','stage-4',
 'Contén el equipo comprometido sin perder la capacidad de investigarlo: aíslalo desde Central, valida que sigue gestionable y prepárate para liberarlo.',
 '["Desde la ficha del equipo en Central, ejecuta el aislamiento (Isolate)","Desde la VM, comprueba que no hay navegación ni acceso a recursos de red","Confirma que el equipo sigue reportando a Sophos Central","Si tu lab tiene Sophos Firewall, muestra el estado de Security Heartbeat del equipo","Captura: el equipo marcado como aislado en Central + la prueba de conectividad fallida desde la VM"]'::jsonb,
 'El aislamiento deja abierta solo la comunicación con Sophos Central. No liberes el equipo todavía: lo necesitas aislado para M10.',
 35,'SCE Endpoint · Mod. 6','Evidencia: 2 capturas',350,0,20,'M07',false,true),

('M09','09',4,'Caza activa y hunting',2,
 'Detecciones XDR, MITRE ATT&CK e investigación','radar','stage-4',
 'Prioriza lo que importa: revisa las detecciones de tu equipo, mapéalas a técnicas MITRE ATT&CK y agrúpalas en una investigación lista para escalar al SOC/MDR.',
 '["Ve a Threat Analysis Center > Detections y filtra por tu equipo","Ordena por riesgo e identifica al menos dos técnicas MITRE ATT&CK distintas","Crea una investigación y vincula las detecciones relacionadas","Agrega notas con tu hipótesis: táctica, técnica, alcance","Captura: la lista de detecciones con MITRE + la investigación creada","En notas: las técnicas (ID y nombre) y tu hipótesis"]'::jsonb,
 'Cada detección muestra su táctica y técnica MITRE en el detalle. Busca la ejecución (T1059) y la persistencia que dejó la muestra.',
 35,'SCE Endpoint · Mod. 8','Evidencia: 2 capturas + notas',350,0,20,'M08',false,true),

-- ── Nivel 5 · Respuesta y forense (800) ─────────────────────────────────
('M10','10',5,'Respuesta y forense',1,
 'Live Response: forense en el equipo aislado','terminal','stage-5',
 'Abre una terminal remota en el equipo aislado, encuentra la persistencia que dejó la muestra y elimínala preservando la evidencia.',
 '["Abre una sesión de Live Response en tu VM (sigue aislada desde M08)","Lista procesos y conexiones (tasklist, netstat -ano)","Revisa persistencia: claves Run del registro (reg query) y tareas programadas (schtasks /query)","Obtén el hash del artefacto con certutil -hashfile <ruta> SHA256 y compáralo con M05","Elimina la tarea o clave de persistencia del simulador","Captura: la sesión de Live Response con el hallazgo y el comando de eliminación"]'::jsonb,
 'Busca en HKCU\Software\Microsoft\Windows\CurrentVersion\Run y en las tareas creadas en la última hora. Guarda el hash antes de borrar nada.',
 50,'SCE Endpoint · Mod. 7','Evidencia: 2-3 capturas',400,0,20,'M09',false,true),

('M11','11',5,'Respuesta y forense',2,
 'Remediación y bloqueo del IoC','rotate-ccw','stage-5',
 'Cierra el incidente: limpia la amenaza, bloquea el SHA-256 en toda la organización, verifica que ya no puede ejecutarse y devuelve el equipo a producción.',
 '["Desde el Threat Case, aplica la limpieza de la amenaza","En Global Settings > Blocked Items, agrega el SHA-256 de M05","Intenta ejecutar de nuevo el binario de prueba y confirma el bloqueo","Saca el equipo del aislamiento y verifica que vuelve a la red","Marca el caso como resuelto","Captura: el SHA-256 en Blocked Items + el evento de bloqueo + el caso resuelto"]'::jsonb,
 'Bloquear por SHA-256 aplica a todos los equipos del tenant. Libera el aislamiento solo cuando la persistencia de M10 ya no exista.',
 50,'SCE Endpoint · Mod. 7','Evidencia: 3 capturas',400,0,20,'M10',false,true),

-- ── Jefe final · Ransomware-Phantom (1000) ──────────────────────────────
('M12','BOSS',6,'Jefe final',1,
 'Ransomware-Phantom','ghost','stage-boss',
 'Un ransomware simulado se mueve por cuatro equipos del lab en fases distintas: dos con CryptoGuard activado, uno con persistencia escrita y uno usado como punto de pivote interno. Tienes 40 minutos para identificar al paciente cero, contener los cuatro en el orden correcto, recuperar los archivos y entregar un reporte ejecutivo.',
 '["Identifica los 4 equipos afectados con Threat Cases, Detections y una consulta de Data Lake","Determina el paciente cero y el SHA-256 del binario raíz","Aísla los equipos empezando por el pivote interno y justifica el orden","Confirma la restauración de archivos por CryptoGuard en los equipos cifrados","Elimina la persistencia y bloquea el SHA-256 en Blocked Items","Captura: los 4 equipos aislados + el caso del paciente cero + Blocked Items","En notas: reporte ejecutivo con paciente cero, SHA-256, técnicas MITRE ATT&CK, orden de contención y causa raíz"]'::jsonb,
 'Primero corta el movimiento lateral: el equipo que conecta con los demás va antes que los que ya están cifrados. El Data Lake te dice dónde estuvo el binario aunque el equipo esté apagado.',
 100,'SCE Endpoint · Mod. 3, 6 y 8','Evidencia: 3+ capturas + reporte',1000,0,40,'M11',true,true)
on conflict (id) do update set
  code = excluded.code, level = excluded.level, level_name = excluded.level_name,
  order_in_level = excluded.order_in_level, title = excluded.title, icon = excluded.icon,
  color_token = excluded.color_token, description_md = excluded.description_md, tasks = excluded.tasks,
  hint_text = excluded.hint_text, hint_cost = excluded.hint_cost, chapter_ref = excluded.chapter_ref,
  flag_format_hint = excluded.flag_format_hint, base_points = excluded.base_points,
  estimated_minutes = excluded.estimated_minutes, unlock_after = excluded.unlock_after,
  is_final = excluded.is_final, enabled = excluded.enabled;
