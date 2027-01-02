---
title: "Ahora publico con IA, así que pasé de Wiki.js a Astro"
description: "Cerré el Wiki.js de mi servidor y pasé a un sitio estático en GitHub Pages, tras sopesar qué necesita una wiki personal y la carga de proteger un servidor."
createdAt: 2027-01-02T10:18:37.928Z
updatedAt: 2027-01-02T10:18:37.928Z
tags: ["wikijs", "astro", "github-pages", "ai-agent", "migration"]
---


El 2 de enero de 2027 retiré Wiki.js de `wiki.yowu.dev`. Era una wiki que había mantenido por mi cuenta durante varios años en mi propio servidor. Ahora esa dirección sirve un sitio estático hecho con Astro y alojado en GitHub Pages.

Wiki.js sigue siendo una wiki de código abierto atractiva. Lo que cambió fue mi forma de publicar. Después de ese cambio, ya usaba muy pocas funciones de la wiki.

## La 3.0, casi cuatro años después

Las entradas sobre Wiki.js más antiguas que quedan en esta wiki son del 1 de diciembre de 2022. Una de ellas explica [cómo generar sitemap.xml por cuenta propia](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js) (en coreano) y empieza así:

> Está previsto que Wiki.js 3.0 admita oficialmente el sitemap, así que este es un método para usar mientras tanto.

La rama 2.x que yo usaba no cambió mucho después. [La versión 3.0 definitiva](https://js.wiki/blog/2026-wiki-js-3-release) salió el 1 de noviembre de 2026. En ella se reescribieron tanto el backend como el frontend. Por eso no se puede actualizar directamente desde 2.x. Hay que exportar los datos con la [herramienta oficial de migración](https://docs.js.wiki/setup/upgrade), instalar 3.x desde cero e importarlos allí.

Para mí, esa migración era un obstáculo. También revisé las novedades. La 3.0 incorpora la gestión de varios sitios, edición colaborativa en tiempo real y despliegues de alta disponibilidad. Pero esta wiki solo la uso yo. La mayoría eran funciones que no iba a usar.

## Un editor que cada vez usaba menos

El punto fuerte de Wiki.js es su editor de Markdown, que permite escribir directamente en el navegador. También tenía inconvenientes. Costaba usarlo al escribir en coreano o al pegar imágenes directamente. No he comprobado si 3.x ha mejorado en esto.

El caso es que cada vez tenía menos motivos para escribir con ese editor. Salvo lo que publico en Brunch, una plataforma coreana de escritura, todas mis entradas técnicas y notas las publico a través de la IA. En febrero de 2026 creé además un [servidor MCP](/es/dev/ai-agent/requarks-wiki-mcp) para que los agentes de IA pudieran buscar, escribir y corregir entradas en Wiki.js. Contando solo las entradas en coreano que quedan en esta wiki, 5 se escribieron en 2025 y 99 en 2026.

Así que decidí renunciar al editor de Wiki.js y a sus pantallas de gestión de entradas. Construí un sitio solo con las funciones que necesito. Las entradas son archivos Markdown en un repositorio Git, y la IA lee las reglas del repositorio para escribirlas y revisarlas.

## La carga de tenerlo en mi propio servidor

Wiki.js necesita un servidor. Durante varios años, mi propio servidor hizo ese trabajo.

A medida que la IA aumentaba los riesgos de seguridad, esta configuración empezó a pesarme. Aunque Wiki.js estaba aislado con Docker, una aplicación capaz de crear, modificar y borrar entradas estaba abierta al exterior en mi servidor. Al pasar a un sitio estático desaparecieron la pantalla de inicio de sesión y la base de datos. Las peticiones para consultar la wiki ni siquiera llegan ya a mi servidor.

Estoy creando aparte un editor para corregir las entradas a mano. Mi plan es mantenerlo separado de la wiki y que solo yo pueda acceder a él.

## Una migración de tres días

La migración también se la encargué a la IA. El primer commit del nuevo repositorio es del 31 de diciembre de 2026, y cambié el dominio el 2 de enero. De las 382 páginas de la antigua wiki trasladé 369, conservando su fecha de creación original y su dirección. También me ocupé de que las direcciones de las 13 que no trasladé no devolvieran un 404. Al cambiar el dominio, el sitio [tardó unos 10 minutos en abrirse por HTTPS](/ko/dev/WAS/dev-domain-github-pages-certificate) (en coreano).

Los modelos de IA actuales rinden mejor, así que trasladar las entradas existentes no resultó muy difícil.

## El nombre se queda

De momento mantengo el nombre YOWU DEV WIKI. Creo que este sitio acabará siendo un blog técnico personal y, a la vez, una wiki. Aun así, es la continuación del anterior `wiki.yowu.dev`, así que no le cambié el nombre.

A partir del 2 de enero de 2027 pongo fin al patrocinio que daba al autor original de Wiki.js. Me marcho apenas dos meses después de la salida de la 3.0, pero sigo deseando que a Wiki.js le vaya bien.

## Entradas relacionadas

- [requarks-wiki-mcp — Wiki.js MCP Server](/es/dev/ai-agent/requarks-wiki-mcp)
- [Los dominios .dev no se abren hasta que GitHub Pages emite el certificado](/ko/dev/WAS/dev-domain-github-pages-certificate) (en coreano)
- [Añadir un sitemap.xml provisional a Wiki.js](/ko/dev/Wiki-js/How-to-add-temporary-sitemap-xml-to-Wiki-js) (en coreano)

## Referencias

- [Wiki.js 3.0 Release](https://js.wiki/blog/2026-wiki-js-3-release): js.wiki
- [Upgrade from 2.x](https://docs.js.wiki/setup/upgrade): docs.js.wiki
- [uyu423/dev-wiki](https://github.com/uyu423/dev-wiki): el repositorio del nuevo sitio
