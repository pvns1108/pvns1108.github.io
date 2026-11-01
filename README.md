# PK City: Prakash Kumar's drivable portfolio

A cinematic 3D portfolio where the city is the interface. Visitors fly over **PK City** at night, meet Prakash beside the hero car, then drive (or get driven) through one district per part of the resume:

| Stop | District | What it shows |
|---|---|---|
| 1 | City Gate | Profile, availability, about, quick facts and stats |
| 2 | Education District | PSIT (B.Tech CSE), C.H.S. BHU, Sunbeam English School |
| 3 | Technology District | Six skill towers: languages, frontend, backend & APIs, AI & ML, data & analytics, tools |
| 4 | Projects Boulevard | FreshLink, Campus ERP, Jarvis, Developer Portfolio, VoiceShield, CaseLink AI |
| 5 | Certificates Plaza | 10 certificates (courses, job simulations, hackathons) shown as framed images |
| 6 | Experience District | DevHack 2026 (IIMT University), Adobe University Hackathon, Sangyan (IIT BHU) |
| 7 | Contact Garage | Email, phone, GitHub, LinkedIn, previous portfolio, resume PDF |

Text is built into the world: painted road labels, gateway arches, facade lettering, LED tower screens, kerbside blade signs and billboards. Clicking a landmark (or pressing **E** next to it) opens a readable panel with the full details and links.

## Features

- **Racing-game look**: a detailed procedural sports car (clear-coat paint with real-time city reflections, LED headlights, light bar, GT wing, quad exhausts with boost flames, multi-spoke wheels with brake calipers, suspension pitch and roll), wet asphalt with puddle reflections, volumetric streetlight beams, neon building trims, cross-street traffic, tyre smoke, and a post-processing stack (bloom, colour grade, speed blur, chromatic aberration, vignette, grain). A GFX toggle switches to a lighter mode for slower devices.
- **Driving**: arcade physics with boost (Shift), handbrake drifting (Space), a six-speed gearbox driving the engine note, camera shake and speed-based field of view.
- **HUD**: tachometer/speedometer with gear and boost meters, rotating minimap with district markers, "entering district" banners, and angled racing-style menus.

- **Cinematic intro**: aerial city reveal, character reveal beside the car, walk-in and ignition (headlights and engine), then a choice between a guided tour or free driving. The intro can always be skipped.
- **Guided tour**: the car drives itself between districts (with a U-turn when going back), frames each district with a camera shot and opens its panel. Prev/Next, the route bar or keys 1–7.
- **Free roam**: W A S D / arrow keys, Shift to boost, Space to drift, E to open the nearest landmark. On-screen pedals and a boost button on touch devices.
- **Classic view**: a plain, accessible HTML version of everything, linked from every screen and shown automatically if WebGL or the CDN is unavailable.
- **Accessibility**: keyboard control throughout, visible focus, Esc closes panels, reduced-motion support (no intro, instant camera cuts), screen-reader labels.
- **Sound**: synthesised engine and city ambience (no audio files), with mute and volume controls.
- **Performance**: merged and instanced geometry, canvas-generated textures (no image downloads except the portrait), optional glow post-processing (off by default on touch devices).

## Edit the content

Every fact lives in [`js/data.js`](js/data.js): name, summary, education, skills, projects, certifications, hackathons and contact links. Signs, billboards, panels and the classic view are generated from that file, so update it and reload. Only publish real details and working links.

## Run locally

It is a static site with no build step. ES modules need a web server (opening the file directly will not work):

```bash
cd portfolio
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy to GitHub Pages

Copy the contents of this folder into the repository that serves https://pvns1108.github.io (or any repository with GitHub Pages turned on) and push. No build is needed.

## Stack

- [Three.js](https://threejs.org) r160 (loaded from jsDelivr through an import map) for the city, car, character and lighting
- [GSAP](https://gsap.com) 3.12 (cdnjs) for the intro timeline, tour driving and UI motion
- Plain HTML, CSS and JavaScript modules; Google Fonts (Saira, Saira Condensed, Big Shoulders Display, IBM Plex Sans)

## Files

```
portfolio/
├── index.html          page shell, HUD, panels, loader
├── css/style.css       all styling (single dark theme)
├── js/data.js          portfolio facts and the district route
├── js/content.js       HTML for panels and the classic view
├── js/classic.js       classic view + fallback when 3D cannot start
├── js/main.js          3D world, intro, tour, driving, input, audio
├── js/car.js           procedural hero car model
├── js/fx.js            post-processing, tyre smoke, traffic
├── js/hud.js           speedometer, minimap, district banner
└── assets/             portrait, resume PDF, certificates/ and projects/ images
```
