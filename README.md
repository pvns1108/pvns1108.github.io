# PK City: Prakash Kumar's drivable portfolio

A cinematic 3D portfolio where the city is the interface. Visitors fly over **PK City** at dusk just after rain, meet the driver beside the hero car, then drive (or get driven) through one district per part of the resume:

| Stop | District | What it shows |
|---|---|---|
| 1 | City Gate | Profile, availability, about, quick facts and stats |
| 2 | Education District | PSIT (B.Tech CSE), C.H.S. BHU, Sunbeam English School |
| 3 | Technology District | Six skill towers: languages, frontend, backend & APIs, AI & ML, data & analytics, tools |
| 4 | Projects Boulevard | FreshLink, Campus ERP, Jarvis, Developer Portfolio, VoiceShield, CaseLink AI |
| 5 | Certificates Plaza | 10 certificates (courses, job simulations, hackathons) shown as framed images |
| 6 | Experience District | DevHack 2026 (IIMT University), Adobe University Hackathon, Sangyan (IIT BHU) |
| 7 | Contact Garage | Email, phone, GitHub, LinkedIn, previous portfolio, resume PDF |

Text is built into the world: road paint, steel gantries, extruded channel letters, LED walls, kerbside totems and back-lit hoardings. Clicking a landmark (or pressing **E** next to it) opens a readable panel with the full details and links.

## Features

- **A real place, not boxes**: a modelled building kit (windows, balconies, AC units, shopfronts, shutters, water tanks) instanced about 7,000 times, finished with scanned plaster, brick and concrete that picks up grime and rain streaks. Path-traced rooms sit behind the windows with true depth. Street trees sway, people walk with motion-captured steps, cables sag between lamp posts.
- **One lighting model for everything**: a photographed dusk sky, every street lamp evaluated with a real luminaire distribution, light spilling from shopfronts, and shadows from the two nearest lamps that sweep past the car.
- **Wet road**: scanned asphalt with cracks, repairs, worn paint and manholes; water settles in the low ground and mirrors the city, damp asphalt smears it.
- **A film camera**: ambient occlusion, light scattered in damp air, temporal anti-aliasing, motion blur that keeps the car sharp, depth of field in staged shots, lens bloom, the AgX tone curve, a colour grade and fine grain.
- **Runs itself**: the page guesses a level from the graphics chip, then measures real frames and moves between nine levels to keep the frame rate steady. If a driver rejects an effect, it steps down until the picture is right. `?level=0` to `?level=8` pins a level for testing.
- **Driving**: arcade physics with boost (Shift), handbrake drifting (Space), a six-speed gearbox driving the engine note, camera shake and speed-based field of view.
- **HUD**: tachometer/speedometer with gear and boost meters, rotating minimap with district markers, "entering district" banners, and angled racing-style menus.

- **Cinematic intro**: aerial city reveal, character reveal beside the car, walk-in and ignition (headlights and engine), then a choice between a guided tour or free driving. The intro can always be skipped.
- **Guided tour**: the car drives itself between districts (with a U-turn when going back), frames each district with a camera shot and opens its panel. Prev/Next, the route bar or keys 1–7.
- **Free roam**: W A S D / arrow keys, Shift to boost, Space to drift, E to open the nearest landmark. On-screen pedals and a boost button on touch devices.
- **Classic view**: a plain, accessible HTML version of everything, linked from every screen and shown automatically if WebGL 2 or the CDN is unavailable.
- **Accessibility**: keyboard control throughout, visible focus, Esc closes panels, reduced-motion support (no intro, instant camera cuts), screen-reader labels.
- **Sound**: synthesised engine and city ambience (no audio files), with mute and volume controls.
- **Download**: about 10 MB of compressed meshes and textures; phones use half-size surfaces and no shadow maps.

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

- [Three.js](https://threejs.org) r160 (loaded from jsDelivr through an import map)
- [GSAP](https://gsap.com) 3.12 (cdnjs) for the intro timeline, tour driving and UI motion
- Plain HTML, CSS and JavaScript modules; Google Fonts (Saira, Saira Condensed, Big Shoulders Display, IBM Plex Sans)

## Files

```
├── index.html          page shell, HUD, panels, start screen
├── css/style.css       interface and classic view
├── js/
│   ├── data.js         all portfolio content (edit this)
│   ├── content.js      panel and classic-view HTML from data.js
│   ├── classic.js      fallback and classic view
│   ├── main.js         camera, driving, intro, input, audio, game loop
│   ├── world.js        loads the assets and assembles the city
│   ├── districts.js    the seven districts and their landmarks
│   ├── city.js         building kit, facade material, interiors
│   ├── ground.js       road, pavements, puddle reflections
│   ├── light.js        sky, street lamps, haze: the shared lighting model
│   ├── props.js        street furniture, trees, cables
│   ├── people.js       driver and pedestrians
│   ├── car.js          hero car · traffic.js other cars
│   ├── signs.js        3D letters, LED walls, hoardings
│   ├── post.js         the film camera
│   ├── quality.js      automatic graphics levels
│   ├── effects.js      tyre smoke and road spray
│   ├── assets.js       mesh and texture loading
│   └── hud.js          speedometer, minimap, banners
└── assets/
    ├── world/          meshes and textures of the city
    ├── certificates/   the real certificates
    ├── projects/       project screenshots
    └── CREDITS.md      sources and licences
```

## Credits

See [`assets/CREDITS.md`](assets/CREDITS.md). The hero car is adapted from "Car Concept" by Eric Chadwick, © Darmstadt Graphics Group GmbH, CC BY 4.0.
