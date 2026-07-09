# Correcciones labsdomo.com — guía de aplicación

> **Importante sobre el despliegue:** los cambios deben entrar por el **repositorio de GitHub**
> conectado a Vercel (proyecto `labsdomo`), no por un deploy manual. El sitio tiene backend
> (APIs `/api/firewall/register`, `/api/firewall/start`, board y Supabase) que vive en ese repo;
> un deploy manual que no incluya todo lo borraría. Editen los archivos indicados, hagan commit
> y Vercel redesplegará solo.

---

## 1. `/instructor/` — no cargaba (página sin estilos ni funcionalidad)

**Causa:** el `index.html` de instructor pide `styles.css` y `app.js` con rutas **relativas**.
Al entrar a `/instructor/` (con barra final), el navegador los busca en `/instructor/styles.css`
y `/instructor/app.js` → **404**. Los archivos están en la raíz del sitio.

**Archivo a editar:** el `index.html` del laboratorio de instructor (el que se sirve en `/instructor/`).

### Cambio A — en el `<head>`
```
BUSCAR:
<link rel="stylesheet" href="styles.css">

REEMPLAZAR POR:
<link rel="stylesheet" href="/styles.css">
```

### Cambio B — antes de `</body>`
```
BUSCAR:
<script src="app.js"></script>

REEMPLAZAR POR:
<script src="/app.js"></script>
```

> Si `styles.css` y `app.js` NO están en la raíz sino en otra carpeta, ajusten la ruta absoluta
> a donde estén (p. ej. `/instructor-assets/styles.css`). La clave es que empiece con `/`.

---

## 2. `/firewall` — quitar "Cali · Junio 2026" (página genérica para cualquier ATC)

**Archivo a editar:** el `index.html` que se sirve en `/firewall`.
Son 15 reemplazos de texto. **No tocar el bloque `<style>` ni el `<script>` del formulario.**

| # | Ubicación | BUSCAR | REEMPLAZAR |
|---|-----------|--------|------------|
| 1 | `<title>` | `labsdomo/Firewall · Caza la bandera · CTF Sophos ATC Cali 2026` | `labsdomo/Firewall · Caza la bandera · CTF Sophos ATC` |
| 2 | brand-tag (topbar y footer, **2 veces**) | `CTF · Sophos ATC · Cali` | `CTF · Sophos ATC` |
| 3 | eyebrow del hero | `ATC FIREWALL · CALI · JUNIO 2026` | `ATC FIREWALL` |
| 4 | terminal trailer (**3 veces**) | `admin@CALI-EDGE-01:~$` | `admin@FW-EDGE-01:~$` |
| 5 | BOSS (nivel + feature, **2 veces**) | `Operación Cali` | `Operación Blackout` |
| 6 | eyebrow de registro | `▸ ÚLTIMOS CUPOS · CALI · JUNIO 2026` | `▸ CUPOS DISPONIBLES` |
| 7 | leaderboard fila 1 | `María García · Bogotá` | `María García` |
| 8 | leaderboard fila 2 | `Tú · Cali` | `Tú` |
| 9 | leaderboard fila 3 | `Diego Vélez · Cali` | `Diego Vélez` |
| 10 | leaderboard fila 4 | `Laura Quintero · Medellín` | `Laura Quintero` |
| 11 | leaderboard fila 5 | `Carlos Restrepo · Cali` | `Carlos Restrepo` |
| 12 | texto reg-pitch | `curso oficial Sophos ATC Firewall en Cali` | `curso oficial Sophos ATC Firewall` |
| 13 | ejemplo anonimización | `SFW-CALI-0042` | `SFW-0042` |
| 14 | footer contacto | `<a href="#">Cali · Colombia</a>` | `<a href="#">Colombia</a>` |
| 15 | footer crédito | `Construido por jose David Almanza` | `Construido por José David Almanza` |

> Opcional: en el `<select id="fw_city">` puedes dejar "Cali" como una opción más entre ciudades,
> ya no es la única/predeterminada de forma problemática. Si quieres, cambia el primer `<option>`
> a un placeholder genérico como `<option value="">Selecciona tu ciudad</option>`.

---

## 3. `/endpoint` — quitar "Cali · Julio 2026" (genérico igual que Firewall)

**Archivo a editar:** el `index.html` que se sirve en `/endpoint`.

| # | Ubicación | BUSCAR | REEMPLAZAR |
|---|-----------|--------|------------|
| 1 | `<title>` | `labsdomo/Endpoint · Caza al adversario · CTF Sophos SCE Cali 2026` | `labsdomo/Endpoint · Caza al adversario · CTF Sophos SCE` |
| 2 | brand-tag (topbar) | `SCE · Sophos Threat Hunt · Cali` | `SCE · Sophos Threat Hunt` |
| 3 | eyebrow del hero | `SCE ENDPOINT · CALI · JULIO 2026` | `SCE ENDPOINT` |
| 4 | eyebrow de registro | `▸ ÚLTIMOS CUPOS · CALI · JULIO 2026` | `▸ CUPOS DISPONIBLES` |
| 5 | texto reg-pitch | `curso oficial Sophos SCE Endpoint en Cali` | `curso oficial Sophos SCE Endpoint` |
| 6 | brand-tag (footer) | `SCE · Threat Hunt · Cali` | `SCE · Threat Hunt` |
| 7 | footer contacto | `<a href="#">Cali · Colombia</a>` | `<a href="#">Colombia</a>` |
| 8 | footer crédito | `Construido con propósito en Cali` | `Construido con propósito` |

> El `scene-readout` del hero tiene una fecha `2026-07-08 14:22:08` — es solo decorativa
> (simula un escaneo). Puedes dejarla o cambiarla; no menciona ciudad.

---

## 4. `/` (raíz) — nueva portada de bienvenida ATC Sophos

**Archivo:** `index.html` (adjunto: `index.html`). Es contenido **nuevo y completo**,
autónomo (todo el CSS va inline, sin dependencias rotas). Colócalo como la página raíz del sitio.

- Título: "Bienvenidos a los ATC Sophos"
- Dos tarjetas-botón: **Firewall** (verde, → `/firewall`) y **Endpoint** (teal, → `/endpoint`)
- Respeta la identidad visual de los labs (paleta oscura, Space Grotesk / Inter / JetBrains Mono,
  bandera animada para Firewall y radar animado para Endpoint)
- Responsive y con `prefers-reduced-motion` respetado

> **Ojo con el routing:** hoy la raíz `/` sirve el lab Endpoint. Al poner esta portada como `/`,
> asegúrate de que `/endpoint` siga apuntando al lab Endpoint (revisa `vercel.json` o la estructura
> de carpetas). Si el lab Endpoint vivía como el `index.html` raíz, muévelo a una carpeta `/endpoint/`
> y deja esta portada como raíz.

---

## Resumen de archivos
- **Editar en repo:** `index.html` de instructor (2 líneas), `index.html` de firewall (15 textos),
  `index.html` de endpoint (8 textos).
- **Añadir en repo:** `index.html` de la portada (raíz) — archivo adjunto.
- **No tocar:** APIs `/api/...`, `board.html`, Supabase, `styles.css`, `app.js`, bloques `<style>`.
