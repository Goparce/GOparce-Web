# GO PARCE — Implementación web y administrativa v1.6

Implementada directamente en C:/Users/USER/OneDrive/Escritorio/Go parce, rama desarrollo/web-institucional-v1.6. Base web: 50f2b9d325322c8bd80b796772b620396629d673. Android revisado: 55310cbf439aacd498cd7d588627764a7922f12a. Fuente: documento maestro 1.6 de 11/12/2026, secciones 24–30 y ambas referencias visuales. Los textos editoriales siguen sujetos a revisión del titular.

## Comportamiento entregado

- panel/web.html es la entrada institucional; HTML/CSS/JS propios en panel/landing. La raíz del mismo Express sirve esta página; /panel conserva el panel existente.
- Diseño híbrido morado/blanco, navegación fija y móvil, secciones editoriales, FAQ, territorios informativos sin mapas, tres rutas de interés y recursos ausentes sin imágenes rotas ni enlaces ficticios.
- Tres WebP originales intactos. Fuentes Poppins e Inter locales con sus licencias OFL, sin llamadas a Google Fonts durante la visita.
- Nuevos accesos Página web, CRM y Beta desde panel/admin.html, usando la sesión y los permisos existentes. No se duplicaron usuarios, categorías, planes ni autenticación.
- CMS: textos, visibilidad, redes HTTPS verificadas, anuncios con fechas, mantenimiento, imágenes, marca, catálogo editorial, territorios, funciones Android, FAQ y SEO. Guardado como borrador, vista previa real con imágenes privadas, publicación explícita, programación con zona horaria y restauración como borrador. Conflictos concurrentes devuelven 409.
- Imágenes en web_activos, optimización WebP sin EXIF, variantes 480/960, deduplicación SHA-256, derechos y alt, límite de 2 MB y 100 imágenes. Logos cargados como originales conservan sus bytes. Inventario paginado; binarios privados solo con autorización, públicos solo si referenciados por revisión efectiva.
- PDF legales separados, máximo 5 MB, firma comprobada y rechazo de indicadores de contenido activo. Borrador privado, metadatos, revisión, vigencia, publicación y retirada. Versiones publicadas inmutables: para reemplazar el archivo se carga otra versión. No existe borrado de documentos históricos.
- Catálogo consultado desde Categoria con estado activo, _id string; la configuración editorial no altera Android. Altas, cambios y bajas se reflejan sin copiar el catálogo funcional.
- CRM: CSV UTF-8/UTF-16LE y XLSX de una sola hoja original; selección de perfil, mapeo interno de encabezados desconocidos, vista previa, errores por fila, confirmación idempotente y preservación de seguimiento. No exige editar el archivo original. Solo se conservan las columnas necesarias mapeadas, excluyendo documentos, NIT y contraseñas.
- Filtros, detalle, estados aprobados, notas, próxima fecha Bogotá, historial, supresión, exportación CSV/XLSX protegida y neutralización de fórmulas. Estadísticas por perfil/estado y endpoints de agregación territorial/categoría.
- Beta independiente para web y Android. Invitaciones individuales con token aleatorio de 256 bits, hash, canal, destinatario, caducidad, reserva concurrente, uso único y revocación. La creación no crea cuentas. Las invitaciones se generan en modo de simulación, sin envío real.
- Métricas diarias agregadas con eventos y referencias acotados, límites por IP sin persistir identificadores personales. Distinción explícita entre clic Forms e importación CRM. Medición inicialmente apagada.
- SEO configurable, canónica goparce.co, robots, sitemap, favicon oficial, noindex administrativo y previews, cabeceras públicas. Mantenimiento solo en web pública con HTTP 503; API, panel, Android y documentos vigentes permanecen disponibles.

## Archivos principales

backend/web-base.js: utilidades, límites y modelos. web-contenido.js: semilla editorial y validación. web-institucional.js: CMS, recursos y legal. crm-preinscripciones.js: importación, CRM y exportación. beta-acceso.js: reglas e invitaciones. web-estadisticas.js: métricas. web-rutas.js: entrega HTML, SEO y rutas. backend/index.js integra los módulos y conserva las rutas previas. panel/landing/admin.js sirve a admin-web.html, admin-crm.html y admin-beta.html.

## Configuración y permisos

Node >=22. Desde backend: npm ci; npm test; npm start. Se mantienen MONGODB_URI, JWT_SECRET, PORT y el resto de variables existentes. No copiar credenciales al código. WEB_CUOTA_MB es opcional (512 por defecto, techo duro 512 para esta fase). La lectura dbStats mide almacenamiento e índices; aviso desde 70%, cargas bloqueadas antes de 85%. Su exactitud y permisos deben comprobarse en Atlas real.

Permisos nuevos: web:leer, web:editar, web:activos, web:documentos, web:publicar, web:estadisticas; crm:leer, crm:editar, crm:importar, crm:exportar, crm:estadisticas, crm:suprimir; beta:leer, beta:configurar, beta:invitar. Superadmin los satisface por el mecanismo existente. Otros perfiles deben recibirlos deliberadamente en permisosAdmin; no se amplían roles por defecto. Cada endpoint valida en servidor.

Colecciones nuevas: web_config, web_revisiones, web_activos, web_documentos, preinscripciones, importaciones_forms, preinscripciones_historial, beta_config, beta_invitaciones, web_estadisticas_diarias y web_auditoria. Los documentos editoriales incluyen categorías y territorios como metadatos de revisión: no se crean catálogos funcionales duplicados. Los índices se declaran en los esquemas; comprobar creación en el entorno autorizado antes de activar.

La programación se resuelve al consultar la revisión efectiva por fecha, sin cron ni servicio externo. Funciona tras suspensión/reinicio de Render. Sustituir o cancelar una programación materializa la versión que ya es efectiva, evitando volver a una antigua. Cada archivo se almacena una vez; revisiones contienen referencias. Los activos con referencias históricas no se pueden borrar. Retención de revisiones y limpieza adicional deben acordarse antes de operar con volumen: por seguridad no se purgan automáticamente versiones ni documentos legales.

Las importaciones sin confirmar caducan en una hora mediante TTL; tras confirmar se eliminan las filas transitorias. Se guarda resumen y huella. La huella de respuesta impide reimportación tras supresión sin conservar los datos de contacto. La supresión elimina notas e historial, vacía datos originales y revoca invitaciones. Las importaciones parciales pueden reintentarse sin duplicar registros.

## Canales y compatibilidad

Android conserva /login, /login/turista y /registro, /registro/turista; las rutas existentes de entidad siguen siendo compatibles. El panel de entidades pasa a /web-cuentas/login/entidad y /web-cuentas/registro/entidad. El backend fija las reglas por ruta; no confía en un campo de canal enviado por el cliente. Son canales lógicos de API, no una prueba criptográfica de que un cliente sea el binario Android. No es posible impedir que otro cliente llame a las rutas móviles sin modificar/atestiguar Android, fuera del cambio autorizado. Esta limitación se documenta, no se presenta como aislamiento físico.

Configuración inicial: acceso abierto en ambos canales; registro web cerrado al público y preparado por invitación; Android conserva su registro previo para no interrumpirlo. El acceso administrativo no depende de estos interruptores. El token de invitación web se recibe en fragmento, se retira de la URL y se mantiene solo en memoria durante el registro. La reserva y consumo se realizan con operaciones condicionales de MongoDB, sin asumir transacciones multidocumento. Si falla la incorporación antes de consumir se compensa el usuario; si el consumo ya terminó, un fallo de seguimiento CRM no elimina la cuenta.

## Activación posterior pendiente

1. Incorporar fotografías, capturas verificadas, enlaces sociales/WhatsApp y los tres enlaces Google Forms desde el panel.
2. Incorporar PDF legales definitivos, revisarlos y publicarlos con vigencia. Seleccionar documentos requeridos y comprobar autorizaciones, conservación y formularios; publicar la configuración. Hasta entonces Forms, importación real e invitaciones reales quedan bloqueados. NODE_ENV=test solo permite fixtures en bases temporales; nunca usarlo en producción.
3. Validar el mapeo de los tres formularios con exportaciones reales anonimizadas. Las pruebas actuales son ficticias: no certifican encabezados todavía no entregados. Adaptar mapeo en panel si difieren; no modificar el archivo original.
4. Confirmar disponibilidad de funciones Android y añadir capturas antes de mostrarlas. La demo interactiva solo muestra pestañas con función verificada y captura asignada.
5. Aprobar textos editoriales y condiciones comerciales. Los planes siguen administrados por su módulo existente y ocultos en la web; no se publican precios ni condiciones inventadas.
6. Confirmar consumo real Atlas, permisos dbStats, latencia Render Free, correo y reglas de datos. El envío real de invitaciones no está habilitado; el modo implementado entrega tokens de simulación a administradores autorizados. Se conserva Resend para recuperación existente.

## Pruebas realizadas

14 pruebas automáticas aprobadas en backend/tests: contenido inicial; validación de estructuras/URLs; CSV y mapeo; prevención de fórmulas; XLSX; permisos en endpoints; catálogo sincronizado; borrador/publicación/programación/restauración; recursos privados/firma/EXIF/deduplicación/protección; bloqueo de captación; PDF y mantenimiento; importación idempotente, seguimiento/exportación/supresión; independencia beta y uso único/revocación.

Servidor completo original levantado con MongoDB temporal y cuentas ficticias: raíz, recursos, panel nuevo, login admin y permisos reales, acceso sin sesión denegado, login Android, registro Android conservado, registro web cerrado, carga binaria con middleware global y páginas existentes de login/registro/panel/QR. No se leyó ni modificó Atlas de producción.

Revisión en navegador: anchos 360,390,768,1024,1440 sin desbordamiento horizontal ni imágenes rotas; tres botones Forms deshabilitados. Menú móvil abre/cierra. Login administrativo, menú nuevo, edición/guardado de borrador, preview autenticada con renderizador público, pantallas CRM/importación/Beta verificadas. Foco visible y reduced-motion definidos en CSS; acordeones nativos, pestañas con teclado. No se certifica auditoría externa WCAG ni ejecución física de Android; faltan pruebas operativas con material y datos reales aprobados.

## Preparación para GitHub

No se ha hecho push ni merge. Revisar git status y git diff en la carpeta del Escritorio. Mantener fuera .env, credenciales, node_modules, exportaciones CRM y datos de prueba. El script preexistente backend/scripts/bootstrap-admin-produccion.js estaba sin seguimiento antes de esta tarea y no se modificó ni debe agregarse accidentalmente. Android tenía cambios locales previos y se dejó intacto.

Agregar explícitamente los archivos de esta implementación y la documentación, ejecutar npm test, revisar el diff y crear el commit de la rama. Subir después la rama a GOparce-Web y abrir PR. Antes de merge, verificar si Render despliega automáticamente master: subir/mezclar en la rama de producción puede desplegar y requiere autorización separada.

## Despliegue autorizado posterior

1. Guardar commit anterior y respaldo de la base según procedimiento vigente, sin exportar datos a este repositorio.
2. Revisar PR, pendientes legales y configuración del servicio Render existente: raíz backend, comando npm ci --omit=dev y npm start. No crear otro hosting.
3. Con autorización expresa, aplicar commit en el servicio existente, manteniendo sus secretos. Revisar índices y permisos. No cambiar DNS, MX, SPF, DKIM ni DMARC.
4. Verificar / y /panel; goparce.co solo mostrará la nueva web cuando el dominio apunte al servicio correcto ya autorizado. El código usa ese dominio como canónica; no se ha comprobado ni alterado su configuración privada.
5. Probar login admin/entidad/turista, registro Android, recuperación, eventos, cupones, QR, categorías, planes, imágenes y funcionamiento en un dispositivo Android real con las reglas esperadas. Ejecutar smoke de CMS sin activar datos reales.

## Reversión

Revertir el commit de implementación o desplegar el commit anterior con el mismo servicio Render y variables. Reinstalar sus dependencias mediante su lockfile. No eliminar colecciones nuevas ni restaurar una base completa automáticamente: son aditivas y deben conservarse para no perder documentos o consentimientos. Con el backend anterior, sus rutas nuevas no se usan. Si solo se desea revertir contenido, restaurar una revisión como borrador y publicarla explícitamente. Una reversión de código no debe modificar DNS ni configuración Android.

## Riesgos y límites

Pruebas reales de datos Forms, documentos jurídicos, correo, cuota Atlas, Android físico y configuración Render/dominio siguen pendientes. Los límites por IP usan memoria del proceso y son aproximados detrás de proxy; configurar trust proxy únicamente conforme a la topología real de Render, sin confiar ciegamente en X-Forwarded-For. CORS existente se conservó para evitar romper clientes; autenticación sigue siendo Bearer. La inspección de PDF rechaza indicadores de contenido activo pero no sustituye antivirus ni revisión humana del archivo. Los límites de archivo, páginas/hojas y expansión XLSX reducen abuso; validar con muestras reales. Las revisiones y auditorías no purgan datos automáticamente hasta acordar conservación. Dependencias corregidas: Sharp ^0.35.6 y overrides de unzipper ^0.12.5, uuid ^11.1.1 y glob ^15.0.3. npm audit --omit=dev devuelve cero vulnerabilidades tras estas correcciones. La compatibilidad de lectura y exportación XLSX se comprueba en las pruebas. Mantener el lockfile; volver a auditar antes del despliegue.
