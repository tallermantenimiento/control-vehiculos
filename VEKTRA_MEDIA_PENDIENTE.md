# Candidata: incidencias con fotos y vídeo (NO desplegar)
La rama conserva la versión operativa intacta. El frontend no muestra la opción de
adjuntar archivos mientras no exista una API privada autenticada.
No contiene credenciales, reglas abiertas ni cargas reales.

## Contrato de integración que falta
- Configurar window.VEKTRA_MEDIA_CONFIG antes de cargar vektra-media.js, con endpoint
  HTTPS y getToken() asíncrono que devuelve un token de autenticación de corta vida.
  No confiar en uid de URL, porque no acredita identidad. Debe asociarse al usuario
  autorizado real. Central debe tener un rol administrativo comprobado en el servidor.
  No requiere cambiar la URL del terminal, aunque podría precisar una autenticación inicial.
- POST /stage multipart (files, phase, vehicleId, userId, movementId, incidentId).
  Servidor valida identidad, permisos, vehículo/operación, MIME real, tamaño,
  límites y cuota; almacena en un bucket privado sin URL pública. Devuelve
  {files:[{id,type}]} en el orden de entrada. IDs opacos. Hasta 5 fotos 12 MB cada
  una, 1 vídeo 30 MB. No se garantiza aún límite de duración ni compresión.
- Los objetos se preparan antes de la transacción existente de Firestore. Una vez
  confirmada, el documento de incidencia contiene media y movimientoId. Un
  reconciliador servidor debe verificar vínculo y autor, conservar objetos
  confirmados y eliminar staged huérfanos después de un plazo seguro.
  No eliminar automáticamente un archivo confirmado al fallar una respuesta.
- GET /incidents/:incidentId/media/:mediaId: exclusivamente Central autorizada.
  Devuelve binario con MIME verificado. Nunca enlaces públicos ni base64 en Firestore.
- DELETE /incidents/:incidentId/media: exclusivamente Central autorizada.
  Borrado idempotente (no reintegrar archivos borrados). Debe registrar primero
  la solicitud, completar borrado de objetos, y actualizar media:[],
  mediaEliminados, fecha, actor y recuento en incidencia; conservar el movimiento y
  descripción. Devuelve {deleted:true} únicamente cuando finaliza. Reintento seguro
  tras fallos intermedios. No permitir que las reglas Firestore actuales abiertas
  puedan alterar la metadata de autorización o eliminar actas de auditoría.
- CORS únicamente origen de VEKTRA, comprobación de tokens, cuotas por usuario,
  no exposición de tokens, reglas privadas, validación de errores.
- Verificar en entorno aislado que un usuario no puede leer/borrar archivos ni
  suplantar otro; que Central sí puede revisar y borrar; pruebas Android/iOS
  cámara y galería; fallo de conexión y recogidas/devoluciones sin adjuntos.
- No activar la integración ni publicar esta rama hasta completar esas pruebas.
