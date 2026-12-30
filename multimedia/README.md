# VEKTRA Multimedia R02 – acceso actual sin claves móvil

Candidata: mantiene enlaces existentes y no añade identificación al terminal. Un UID visible no es un secreto: cualquier persona que conozca o adivine un identificador activo y una incidencia vinculada podría enviar como ese usuario. Riesgo aceptado por el titular. Nunca se autoriza lectura, descarga o eliminación desde un terminal, aunque conozca el UID.

El Worker comprueba en Firebase usando las reglas existentes (sin cuenta de servicio) que el usuario es habitual, activo y accesoApp no está desactivado; la incidencia pertenece al usuario y tiene multimedia prevista, y su movimiento asociado pertenece al mismo usuario y vehículo, con fase correcta y origen terminal móvil. Comprueba en cada solicitud de subida, incluidos fragmentos y finalización. Ante fallo de acceso, se bloquea, sin relajar reglas.

Cuota D1 de 128 MiB, máximo 8 archivos por incidencia, 5 MiB foto, 20 MiB vídeo, bloque de 512 KiB, máximo 24 archivos / 60 MiB por UID y día UTC (incluye borrados). Mismos identificadores ante reintentos. Central sigue autenticado mediante código privado de un solo uso, sin compartirlo con móviles.

Conservar las tablas antiguas: usar exclusivamente vk_r01_* y la protección adicional vk_r02_daily. Aplicar schema.sql a D1 independiente ya existente vektra-incidencias-media; no borrar datos. Variables FIRESTORE_READ_MODE=existing-client-rules y TERMINAL_UPLOAD_MODE=existing-link solo tras validar conexión y límites reales. El acceso en producción debe permanecer deshabilitado hasta que se compruebe el Worker Android/iOS y Central en una incidencia autorizada.

Los archivos permanecen en cola en memoria si la conexión falla; no recargar el terminal hasta enviar. No se repite recogida/devolución. Central ve multimedia prevista y confirma si llegó; se mantiene texto e historial tras eliminar los archivos.

## R03 – varios PC de Central

Conserva las tablas vk_r01_* y la API de terminales de R02. Los accesos existentes siguen siendo válidos; la nueva página migra el token recordado a una cookie privada HttpOnly, Secure y SameSite=Strict, con caducidad de un año y revocación en servidor. Si las cookies están bloqueadas mantiene el almacenamiento local como alternativa. La opción de recordar este PC privado está marcada por defecto; se puede desmarcar para un acceso de sesión.
Cada Central autorizado puede generar un código independiente de un solo uso (15 minutos) y revocar otros equipos. No se muestran hashes ni credenciales de los equipos. El último equipo activo no se puede revocar desde la interfaz.
Desplegar worker-bundle.mjs en el Worker existente vektra-multimedia-r02, conservando variables y binding MEDIA. No ejecutar migración SQL ni cambiar GitHub Pages hasta verificar la candidata. Acceso de gestión desde /#uid=central&incident=gestion&mode=central. Comprobar dos perfiles independientes del navegador, cerrar pestañas y reabrir, revocar un equipo de prueba, y comprobar que el envío de móviles no cambia. Si ningún equipo conserva su credencial válida, emitir un nuevo código de alta desde D1, exclusivamente para un PC autorizado.
