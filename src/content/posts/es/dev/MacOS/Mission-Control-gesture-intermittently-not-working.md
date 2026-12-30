---
title: "Por qué el gesto de tres dedos de Mission Control falla de forma intermitente, y cómo diagnosticarlo"
description: "Posibles causas y una secuencia de diagnóstico para cuando el gesto de tres dedos de Mission Control en un Magic Trackpad por Bluetooth deja de responder de forma intermitente. Confirmado en macOS 26.1 (Tahoe), a partir de 2026-09."
createdAt: 2026-09-18T09:28:36.532Z
updatedAt: 2026-09-18T09:28:37.724Z
tags: ["bluetooth","macos","troubleshooting","trackpad","mission-control"]
---

> [!NOTE]
> En un Magic Trackpad conectado por Bluetooth, el gesto de deslizar hacia arriba con tres dedos para abrir Mission Control deja de responder de forma intermitente. Posibles causas y una secuencia de diagnóstico para distinguir cuál es. Confirmado en macOS 26.1 (Tahoe, a partir de 2026-09).

## Síntoma

En un Magic Trackpad conectado por Bluetooth, el gesto de deslizar hacia arriba con tres dedos para abrir Mission Control deja de responder de forma intermitente. Mientras tanto, el clic, el scroll y los gestos de dos dedos siguen funcionando con normalidad. Al abrir `Ajustes del Sistema > Trackpad`, el gesto vuelve a funcionar de inmediato.

Esto se reprodujo de forma idéntica en dos Mac distintas. Ambas usan un Magic Trackpad por Bluetooth y ninguna usa Universal Control. Esto descarta un problema de configuración de un solo equipo: parece un problema de la combinación macOS + Magic Trackpad (Bluetooth) en sí.

## Causa

Apple no ha publicado una explicación oficial. Es un bug sin resolver que persiste desde macOS Monterey hasta Tahoe (26.1, a partir de 2026-09). Los reportes de la comunidad apuntan a dos causas que se solapan.

- El proceso `Dock`, que gestiona el reconocimiento de gestos, pierde de forma intermitente su estado de reconocimiento. Usuarios de trackpad integrado reportan el mismo síntoma, así que esta causa es independiente del tipo de trackpad.
- Un Magic Trackpad por Bluetooth cambia su modo de transporte para ahorrar batería (`TPTransportSwitch`). En el momento de ese cambio, `Dock` no logra volver a suscribirse a la nueva sesión multitáctil. Los usuarios de Magic Trackpad inalámbrico reportan esto en una proporción notablemente mayor.

Abrir `Ajustes del Sistema > Trackpad` lo soluciona porque ese panel fuerza una nueva sesión multitáctil para dibujar su vista previa en vivo.

En este Mac, Karabiner-Elements —la misma herramienta usada para [configurar ESC to English](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS)— fue un sospechoso inicial, ya que accede a dispositivos HID con privilegios de root. Al revisar `~/.config/karabiner/karabiner.json` se descartó: solo hay dos teclados registrados, sin ninguna regla para el trackpad ni para dispositivos apuntadores.

## Diagnóstico: distinguir entre las dos causas

Cuando aparezca el síntoma, prueba lo siguiente en orden **antes** de abrir Ajustes del Sistema. El paso que lo solucione indica la causa.

1. Ejecuta `killall Dock` en la Terminal. Dock se reinicia automáticamente y la disposición de las ventanas se conserva. Si esto lo soluciona, la causa es el reconocedor de `Dock`.
2. Si no, desconecta y vuelve a conectar el Magic Trackpad desde el icono de Bluetooth en la barra de menú. Si esto lo soluciona, la causa es la sesión de Bluetooth.
3. Si nada de esto funciona y solo se soluciona al abrir `Ajustes del Sistema > Trackpad`, entonces es la vista previa en vivo de ese panel la que vuelve a suscribir la sesión por una vía distinta.

## Comandos usados para el diagnóstico

Comandos usados para revisar el entorno de macOS y el estado del trackpad Bluetooth.

```bash
# Comprobar batería y modo de transporte del trackpad
ioreg -c AppleDeviceManagementHIDEventService -r -l | grep -iE "Product|BatteryPercent|Transport"

# Detalles de la conexión Bluetooth (HID ACL vs BLE)
system_profiler SPBluetoothDataType | grep -iB3 -A15 "Magic Trackpad"

# Captura de log en vivo: iniciar esto antes de abrir Ajustes del Sistema cuando aparezca el síntoma
log stream --style compact --predicate 'process IN {"Dock","WindowServer","bluetoothd"} OR eventMessage CONTAINS[c] "multitouch" OR eventMessage CONTAINS[c] "TPTransportSwitch" OR eventMessage CONTAINS[c] "MissionControl"'
```

## Soluciones conocidas

| Solución | Indica | Notas |
|---|---|---|
| `killall Dock` | Reconocedor de `Dock` | Se aplica al instante, sin cerrar sesión; conserva la disposición de ventanas |
| Desconectar y reconectar el Bluetooth | Sesión del trackpad | Se hace directamente desde el icono de Bluetooth en la barra de menú |
| Cerrar sesión y volver a entrar | Reconocedor de `Dock` (versión más fuerte) | Úsalo cuando `killall Dock` no lo soluciona |
| Eliminar el trackpad de Bluetooth por completo y volver a emparejarlo | Sesión del trackpad (solución a más largo plazo) | Muchos usuarios reportan menos recurrencia después |
| Desactivar Universal Control | Causa aparte | Solo sospechar si usas Universal Control para vincular varias Mac. Aquí se descarta porque no se usa Universal Control |

## Reportado en línea

Apple no lo ha reconocido oficialmente. Se ha reportado de forma continua desde macOS Monterey hasta Tahoe (26.1, a partir de 2026-09).

- [Mission Control sometimes stops working](https://developer.apple.com/forums/thread/685573): developer.apple.com
- [Mission Control 3 Finger Swipe Gesture Stops Working](https://discussions.apple.com/thread/254330242): discussions.apple.com
- [Trackpad gestures intermittently not working in macOS Tahoe](https://discussions.apple.com/thread/256147845): discussions.apple.com
- [Swipe and Mission Control stop working](https://discussions.apple.com/thread/254326977): discussions.apple.com
- [Trackpad gestures stop working randomly](https://discussions.apple.com/thread/253320997): discussions.apple.com
- [Magic Trackpad Gestures Not Working](https://discussions.apple.com/thread/255904539): discussions.apple.com
- [Magic Trackpad Gestures not working](https://forums.macrumors.com/threads/magic-trackpad-gestures-not-working.2442319/): forums.macrumors.com
- [Universal Control Not Working? Here's How to Fix It](https://www.macrumors.com/guide/universal-control-troubleshooting/): macrumors.com

## Documentos relacionados

- [MacOS 에서 ESC to English 설정하기 (coreano)](/ko/dev/MacOS/Setting-up-ESC-to-English-in-MacOS): dev/MacOS/Setting-up-ESC-to-English-in-MacOS
