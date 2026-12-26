# OhMyGold

Finanzas personales con el rigor de la contabilidad por partida doble. Usted registra lo que pasó (un sueldo, un gasto, una conversión de moneda, un préstamo) y la aplicación escribe por detrás el asiento balanceado.

- Los asientos nunca se editan ni se borran. Un error se anula o se corrige con otro asiento.
- Varias monedas por libro, cada una por separado: la aplicación no convierte una en otra por su cuenta. Una conversión registra lo que usted entregó y lo que recibió, y los informes dan cifras por moneda.
- Informes: saldos, patrimonio neto, ingresos y gastos, flujo de fondos y extracto de cuenta.
- Excel: exportar un libro, descargar una plantilla vacía e importar un archivo en un libro nuevo, con revisión previa.
- Bloqueo de períodos, saldos declarados, registro de auditoría encadenado por hash y una verificación de integridad que vuelve a leer todo el libro.

## Idioma, fechas y horas

**La aplicación está solo en español.** No hay traducciones ni selector de idioma: los textos están escritos directamente en español, incluidas las pantallas de Clerk (`esMX`) y los componentes de HeroUI y React Aria (`es-AR`). El formato de Excel (nombres de hojas, columnas y valores) está en español; los campos y códigos dentro de `Datos` siguen en inglés.

**No hay zonas horarias.** La fecha y la hora de una operación son las que usted escribe, y se muestran igual, sin conversiones: una operación cargada a las 22:00 queda en ese día en cualquier computadora. Se guardan como si fueran UTC.

- «Ahora», en los formularios y en las comprobaciones de fechas futuras o períodos cerrados, es el reloj de su computadora. El navegador lo envía al servidor en el encabezado `x-wall-clock`.
- Los momentos del sistema (cuándo se registró, importó o verificó algo) son instantes reales y se muestran en la hora de su computadora.

**Los números usan coma decimal y punto para los miles** (`1.000,50`), tanto al mostrarlos como al escribirlos. Al escribir, el punto se acepta solo si agrupa miles (`1.500` es mil quinientos); `10.50` o `1.00,5` se rechazan, nunca se interpretan de otra manera.

Dentro del archivo de Excel los números no cambian: punto decimal y sin separador de miles (`1200.50`), igual que en la API y la base de datos. Como `1.500` en una celda de texto podría querer decir mil quinientos, la importación lo rechaza y pide escribir `1500` o `1.5`.

## Ejecutarla

Necesita Node.js 24 (24.11 o posterior), una base de datos PostgreSQL y una aplicación de [Clerk](https://clerk.com).

1. Instale las dependencias.

   ```bash
   npm install
   ```

2. Aplique las migraciones conectándose como **propietario** de la base. Crean las tablas, los triggers, las monedas del sistema y el rol `ohmygold_app`.

   ```bash
   DATABASE_URL="postgres://<owner>:<password>@<host>:5432/<database>" npm run db:migrate
   ```

   En PowerShell, defina primero la variable y bórrela después:

   ```powershell
   $env:DATABASE_URL = "postgres://<owner>:<password>@<host>:5432/<database>"
   npm run db:migrate
   Remove-Item Env:DATABASE_URL
   ```

3. Dé una contraseña al rol de la aplicación, una vez por entorno, como propietario:

   ```sql
   ALTER ROLE ohmygold_app WITH LOGIN PASSWORD '...';
   ```

4. Ponga las tres variables de abajo en `.env.local`, que Git ignora. Aquí `DATABASE_URL` usa `ohmygold_app`, no el propietario.

5. Inicie la aplicación, abra <http://localhost:3000>, cree su cuenta y su primer libro.

   ```bash
   npm run dev
   ```

Para producción, ejecute `npm run build` y después `npm start`.

### En Neon

`neon deploy` escribe `DATABASE_URL` (con pool) y `DATABASE_URL_UNPOOLED` (directa) en `.env`, o en `.env.local` si no existe `.env`. Las migraciones usan la directa. La CLI lee `.env.local` y `.env`, con la misma prioridad que Next: lo que pase por la terminal gana sobre los dos archivos.

Para desarrollar, no use `production`: los asientos no se pueden borrar. Cambie a la branch `dev` con `neon checkout dev`, que actualiza las variables de entorno. `neon.ts` la conserva; las demás branches nuevas vencen a los 7 días.

Esas cadenas se conectan como propietario. La aplicación cambia a `ohmygold_app` dentro de cada transacción, así que la seguridad a nivel de fila se sigue aplicando, pero el propietario de Neon no puede cambiar de rol hasta que usted se lo permita, una sola vez, después de la primera migración:

```sql
GRANT ohmygold_app TO neondb_owner WITH SET TRUE, INHERIT FALSE;
```

Con esta configuración no hacen falta los pasos 3 y 4 para la base de datos. Dar a `ohmygold_app` su propio inicio de sesión, como se describe allí, sigue siendo la opción más estricta: la aplicación nunca tiene la contraseña del propietario.

| Variable | Qué es |
| --- | --- |
| `DATABASE_URL` | Cadena de conexión a PostgreSQL. La aplicación se conecta como `ohmygold_app`, así que se aplica la seguridad a nivel de fila. Solo las migraciones usan el propietario. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clave publicable de Clerk. |
| `CLERK_SECRET_KEY` | Clave secreta de Clerk. Solo en el servidor: nunca la suba al repositorio. |

En una plataforma de hosting, revise dos límites. Importar necesita solicitudes de hasta 300 segundos (`maxDuration` en `app/api/workbook`) y cuerpos de algo más de 5 MiB. Una plataforma con límites menores funciona, pero rechaza los archivos más grandes.

Las revisiones e importaciones ocupan una conexión a la base mientras duran, así que cada usuario puede ejecutar una a la vez y el servidor tres; las demás reciben un 429. La cuenta vive en la memoria de un solo proceso. Con varias instancias (incluidas las funciones serverless) cada una cuenta por su lado: ponga delante un limitador compartido o dimensione el pool de conexiones para todas.

Los roles, las migraciones y el endurecimiento de la base se explican en [server/db/README.md](server/db/README.md) (en inglés).

## Importar y exportar

Todo está en **Importar y exportar**, dentro de un libro. La plantilla también está en `/templates`, enlazada desde **Nuevo libro**.

1. **Exportar este libro** descarga un `.xlsx` con sus cuentas, categorías y operaciones. Lo puede hacer cualquier miembro, también en un libro archivado.
2. Para importar, elija un archivo y un nombre para el libro nuevo y presione **Revisar el archivo**. El informe muestra los saldos que daría la importación, o cada problema con su hoja, fila y columna. Todavía no se guarda nada.
3. Presione **Importar**. Si marcó **Reemplazar**, escriba el nombre del libro actual: cuando el nuevo está completo, el anterior se archiva. Solo un propietario puede hacerlo y no se borra nada. La página compara la cantidad de asientos del libro y del archivo, avisa cuando el archivo tiene menos y enumera lo que el libro nuevo no tendrá. Después, vuelva a definir el bloqueo de período.

A tener en cuenta:

- **Un archivo de Excel es una copia, no un respaldo.** Importar crea un libro nuevo con identificadores nuevos y su propio registro de auditoría. Respalde la base de datos.
- Los totales y la suma de verificación detectan daños, no autenticidad: cualquiera puede editar un archivo.
- Un archivo admite como máximo 5 MiB, 20.000 filas por hoja y, para importarlo desde la aplicación, 5.000 operaciones. Un libro más grande se puede exportar, pero no volver a importar desde aquí.
- El formato actual es la versión 4. Los archivos exportados con las versiones anteriores (la 1 incluía zona horaria; en la 2 las categorías eran cuentas; la 3 llevaba tipos de cambio) se rechazan.
- Si el libro anterior cambió después de la revisión, no se archiva y los dos quedan activos. La página lo indica.
- Si se pierde la respuesta, presione el botón de nuevo: se encuentra la misma importación, no se repite. Si recargó la página, busque primero el libro nuevo en la lista.

El formato, los límites y las verificaciones se explican en [server/db/README.md](server/db/README.md#excel-workbook).

## Cómo está construida

Next.js 16 (App Router), React 19, HeroUI 3, Tailwind CSS 4, tRPC 11 con React Query, Clerk, Prisma 8 y PostgreSQL.

Las dependencias apuntan hacia adentro. `server/domain` tiene las reglas contables y no sabe nada de la base ni de la web. `server/application` tiene los casos de uso y llega al almacenamiento solo por puertos. `server/infrastructure` implementa esos puertos con Prisma y lee y escribe `.xlsx` con exceljs, y `server/api` expone los casos de uso por tRPC, o por HTTP simple para los archivos. La interfaz (`app`, `components`, `lib`) habla solo con esa API. PostgreSQL vuelve a comprobar las reglas críticas con restricciones, triggers y seguridad a nivel de fila.

El dinero es texto decimal desde la base hasta la pantalla, nunca un número de JavaScript.

| Ruta | Qué hay |
| --- | --- |
| `app` | Páginas. Cada una guarda sus componentes al lado. |
| `components` | Componentes usados por más de una página. `components/ui` envuelve HeroUI, que no se importa en ningún otro lado. |
| `lib` | Utilidades del cliente: formato, formularios, tRPC, pruebas. |
| `server` | Dominio, aplicación, infraestructura, API y esquema de la base. |
| `docs/superpowers` | La especificación de diseño y los planes de implementación. |

## Pruebas

| Comando | Qué ejecuta |
| --- | --- |
| `npm test` | Los dos niveles de abajo. No necesita base ni claves. También corre antes de cada commit. |
| `npm run test:unit` | Dominio, casos de uso y lógica pura del cliente, en Node. |
| `npm run test:ui` | Componentes y páginas en jsdom, contra una API falsa. |
| `npm run test:db` | Restricciones, triggers, seguridad a nivel de fila y los casos de uso de punta a punta, en un PostgreSQL embebido. |
| `TEST_DATABASE_URL=... npm run test:db` | Lo mismo más las pruebas de concurrencia, en un servidor real. Ejecútelo antes del primer despliegue. |

Compruebe tipos y estilo con `npx next typegen`, `npx tsc --noEmit` y `npm run lint`.

## Limitaciones conocidas

- **La interfaz no se revisó en un navegador.** Se verificó con pruebas en jsdom, comprobación de tipos y un build de producción. Revise el diseño, el flujo de inicio de sesión y el uso con teclado en la primera ejecución. No hay selector de tema oscuro.
- Los campos de fecha y hora nativos del navegador siguen el idioma del navegador, no el de la aplicación.
- Un libro creado con una versión anterior, que convertía los importes a una moneda principal, no está soportado y puede no abrirse: cree uno nuevo.
- No hay forma de invitar miembros ni cambiar sus roles desde la aplicación.
- Los saldos declarados anteriores y el registro de auditoría no se pueden explorar: la API no tiene un punto de acceso para ellos. La verificación de integridad sí comprueba ambos.
- Un extracto marca una anulación, pero no la operación que anuló.
- Un bloqueo de período se puede mover a un día anterior, pero no quitar.
- La importación y exportación de Excel no se probaron con un archivo guardado por Excel, LibreOffice o Google Sheets, solo con archivos generados por las pruebas.
- Los archivos de Excel no incluyen miembros, configuración, bloqueo de período, saldos declarados ni etiquetas.
- Importar necesita un libro abierto: si todavía no tiene ninguno, cree uno y reemplácelo.
