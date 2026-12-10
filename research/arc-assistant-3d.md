# Can the Arc Assistant robot look truly 3D, and how should more shapes be added?

## Question

The assistant is a flat CSS shape whose eyes tilt in 3D. Can the character itself rotate like a real 3D body, or can the same look be faked convincingly, and which approach scales to more body shapes?

## Date

2026-12-08. Sources read the same day. Code verified against `arc-marketplace/plugins/arc-assistant/main.js` (version 0.8.11) and `vdb-ide` `pluginRuntime.ts` on that date.

## Sources

- CSS-Tricks, "3D Layered Text: The Basics" - https://css-tricks.com/3d-layered-text-the-basics (accessed 2026-12-08)
- Frontend Masters, "How to Create 3D Images in CSS with the Layered Pattern" - https://frontendmasters.com/blog/how-to-create-3d-images-in-css-with-the-layered-pattern (accessed 2026-12-08)
- MDN, `transform-style` - https://developer.mozilla.org/en-US/docs/Web/CSS/transform-style (accessed 2026-12-08)
- MDN, "Using CSS transforms" - https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Transforms/Using (accessed 2026-12-08)
- LogRocket, "Creating 3D effects in CSS" (perspective, reflection, shadow as depth cues) - https://blog.logrocket.com/creating-3d-effects-in-css (accessed 2026-12-08)
- btxx.org, "Faking 3D Elements with CSS" (gradient plus layered inner orb) - http://btxx.org/posts/fake-3d-elements-with-css/ (accessed 2026-12-08)
- Keith Clark, "Creating 3D worlds with HTML and CSS" (constructive vs layered) - https://keithclark.co.uk/articles/creating-3d-worlds-with-html-and-css (accessed 2026-12-08)
- OGL repository (library weight) - https://github.com/oframe/ogl (accessed 2026-12-08)
- three.js bundle measurements, r186/r187 - https://github.com/m4bwav/threewright/blob/main/kb/topics/bundle-size.md (accessed 2026-12-08)

## Findings

### What the code does today

- Verified: the eyes alone carry the 3D. `.arc-assistant-eyes` applies `perspective()` plus `translate3d()` and `rotateX()/rotateY()` driven by `--arc-eye-look-*` and `--arc-eye-tilt-*` (`main.js:384-388`). The body `.arc-assistant-shell` is a flat element with `border-radius`, one background colour, and a transform-only breathing animation (`main.js:372-378`).
- Verified: the mismatch is the problem. Two eyes rotate inside an unrotated, unshaded, single-colour silhouette. The eye planes exist in a 3D space the body is not part of, so the body reads as a sticker holding rotating eyes.
- Verified: shape variation is only `border-radius` presets on one element (`main.js:367-370`, `ROBOT_SHAPES` at `main.js:18-24`). Pebble, square, round, blob, capsule all use the same body element and the same flat fill.
- Verified: `transform` on the shell is already contested. The breathe animation owns `transform` (`main.js:377`), and `is-following`, `is-dragging`, `think`, `speak`, `happy`, `error`, `sleep` overwrite or disable it (`main.js:397-412`). Any continuous tilt must therefore live on a wrapper element, not on the same node as the animation.

### Why rotation alone will not fix it

- Verified by reasoning over the code and sources: on a uniform-colour, featureless silhouette, in-plane rotation of the shape is nearly invisible. A smooth blob looks the same at every yaw angle. What reads as volume is (a) shading that stays fixed in world space while the surface turns, (b) a visible side face or thickness, (c) parallax between the front surface and the body, and (d) a contact shadow. Sources agree: depth cues in CSS are perspective plus light and shadow, not the rotation itself.
- Verified: CSS has no depth primitive. A `div` has width and height but no thickness; volume comes from either stacking many layers along Z (the layered pattern) or assembling faces (the constructive pattern). Both are cited repeatedly.

### Option A: layered DOM or SVG fake (no dependency)

The layered pattern: N copies of the same silhouette at stepped `translateZ` values inside a `preserve-3d` scene. When the scene rotates, the stack shows a side face; a brightness ramp per layer sells the thickness. Combined with a radial-gradient body, a specular blob that counter-moves against the tilt, an inner bottom shadow, and a contact shadow ellipse, this is the classic "fake 3D orb" recipe.

- Verified: `transform-style: preserve-3d` must be set on every non-leaf descendant, and it is not inherited. A single missing node flattens everything below it.
- Verified: these property values force `transform-style: flat` even when `preserve-3d` is set: `overflow` other than `visible`/`clip`, `opacity < 1`, `filter` other than `none`, `clip`, `clip-path`, `isolation: isolate`, `mask-image`, `mask-border-source`, `mix-blend-mode` other than `normal`, and `contain: paint`.
  - Consequence for this robot: the `sleep` mood sets `opacity: 0.85` on the shell (`main.js:412`). If the shell becomes the 3D group, sleep will flatten the eyes. Move opacity to an outer wrapper or dim via colour instead.
  - Consequence: a `filter: drop-shadow()` contact shadow must be a sibling layer outside the `preserve-3d` group, or it flattens the scene.
  - Consequence: `clip-path` cannot sit on the 3D ancestor, but can sit on each leaf layer, which is what an arbitrary-shape variant needs.
- Verified: a common failure is animating `transform` on the same element that carries the scene rotation; the animation wins. Wrap: scene (perspective) -> tilt (transform driven by JS) -> body layers and eyes.
- Unverified but consistent across sources: 6-10 layers at about `1px` to `1.5px` steps are enough at a 40-52px body size; fewer looks stepped, more is wasted paint.
- Trade-off: arbitrary shapes are cheap to add as a data table of `border-radius` sets or `clip-path` paths. Depth, shading, and layer count derive from the same data, so a new shape is one entry, not new CSS. This is the direct answer to "I want to add more shapes".
- Trade-off: it is still a billboard. It can look convincingly rounded when facing the viewer and while tilting a little, but it cannot show the back of the character, and steep angles (beyond roughly 25-30 degrees) expose the extrusion.

### Option B: real 3D with WebGL

- Verified: a real 3D blob with a lit material solves shading and rotation for free; the character can have a back, an antenna, arms, and any geometry. Rotation is a quaternion from cursor position.
- Verified: three.js costs about 125-140 KB gzip for a minimal scene, even with tree shaking; the raw library is about 131 KB gzip for `three.module.js` plus a shared core of about 286 KB gzip when served as separate files. OGL core is about 8 KB gzip, about 29 KB for the full library, and is plain ES modules with no dependencies. For one small blob, OGL or raw WebGL is the right weight; three.js buys an ecosystem the robot does not need.
- Verified: the plugin can ship a library as an asset and load it dynamically. Plugin entry is evaluated from a Blob URL (`pluginRuntime.ts:1256-1271`), so relative `import` specifiers do not resolve, but `api.assets.url("three.module.js")` returns a Blob URL (`pluginRuntime.ts:2442-2446`, documented at `PLUGIN_API.md:659`) that `import()` can load. Marketplace limits are 100 files, 2 MB per file, 5 MB per plugin, which fits any of these libraries.
- Unverified: WebGL2 support in the Tauri Linux webview (WebKitGTK) on the target machine. Must be measured before committing to a canvas character; a fallback to the DOM character is mandatory either way.
- Trade-off: theme colours no longer arrive through inherited CSS variables into the renderer; each colour has to be passed into the material on theme change. Text contrast logic (`robotPalette`, `main.js:161-166`) still applies but must be piped through.
- Trade-off: a render loop, resize handling, DPI, and context-loss handling are new failure modes. A 52px character is a trivial GPU load, but not a zero-cost one.
- Trade-off: `prefers-reduced-motion` still needs an explicit static pose, and accessibility is unaffected because the button and label stay in the DOM.

### Option C: pre-rendered turntable sprites

- Verified technique, unverified for this codebase: render the character in Blender at, say, 16 yaw angles (optionally 3 pitch bands), pack into one atlas, and pick the frame from the cursor angle with `background-position`. A 52px body at 3x is 156px per frame, so 16 frames is roughly 2.5 KB per shape before compression.
- Trade-off: highest visual quality per runtime byte, real lighting and real silhouette changes, and no WebGL dependency. But every shape needs a render pipeline and re-render, and procedural morphs (voice scaling, breathing, blob wobble) cannot deform the sprite. Eyes would stay DOM on top, which is actually desirable because they stay crisp.
- Trade-off: the atlas is an asset file, which the plugin format supports, but it moves art authoring out of the repository's code review.

## Recommendation

Two phases, cheapest first.

**Phase 1 (recommended now): layered CSS fake, built as a small shape system.**

Restructure the robot into scene -> tilt -> (depth stack, body front, eyes) and derive every shape from one data table:

- `.arc-assistant-scene`: `perspective: calc(240 * var(--u))`, `transform-style: preserve-3d`.
- `.arc-assistant-tilt`: `transform: rotateX(pitch) rotateY(yaw)`, `transform-style: preserve-3d`, driven by the existing pointer vector that already feeds `--arc-eye-tilt-*` (`main.js:869-885`). Reuse the same `nx`/`ny`, cap at about 12-15 degrees, damp it on the existing rAF loop.
- `.arc-assistant-depth`: 6-8 absolutely positioned copies of the silhouette at `translateZ(-n * 1px)`, each filled with the body colour mixed toward black by depth. Same radius or path per layer, generated from the shape entry, so one shape entry produces the whole stack.
- `.arc-assistant-body`: the front face, filled with a radial gradient whose highlight is counter-translated against the tilt so the light stays fixed in world space, plus an inset bottom shadow.
- `.arc-assistant-spec`: one small blurred white ellipse at low opacity, positioned opposite the tilt, outside the `preserve-3d` flattening triggers.
- Eyes: keep them as DOM inside the tilt group at a small positive `translateZ`, keep the existing follow/tilt, add a subtle opposite parallax so they sit on the front surface rather than in it.
- Contact shadow: a separate ellipse sibling under the scene, offset and scaled opposite the yaw. Not a `filter` on the scene.
- Move the `sleep` opacity and all transform animations to wrappers that are not the `preserve-3d` ancestor (`main.js:412`, `main.js:377`).
- Shape table: each entry is `{ radius }` or `{ path }` plus optional size overrides. `clip-path` path shapes apply per layer, never on the scene.

This is roughly 40-60 lines of CSS and about 10 lines of JS, keeps every existing mood, and makes adding a shape a data edit. It is honest about its limits: it looks 3D while facing the viewer and tilting a little, not from behind.

**Phase 2 (only if Phase 1 is not enough): real geometry.**

Prefer OGL, not three.js, for one character. Load it with `api.assets.url()` + dynamic `import()`. Model the body as a displaced sphere or an SDF blob in a fragment shader, light it with one key light plus rim light, and render eyes as camera-facing discs. Keep the DOM character as the fallback when `canvas.getContext("webgl2")` is null. Treat sprite turntables as the alternative if art quality matters more than procedural deformation.

Do not rotate the flat body without adding shading. Rotation of a uniform silhouette is invisible and will read as the same sticker, only wobbling.

## Open questions

- Does the Tauri Linux webview expose WebGL2 reliably on the maintainer's machine and on Intel and NVIDIA laptops? Measure before Phase 2.
- How far can the tilt go before the 6-8 layer extrusion looks stepped at 52px? Needs a visual check at 0.6x and 2x robot scale.
- Do marketplace users accept a Blender-to-atlas pipeline for new shapes, or must every shape stay code-only? This decides Phase 2's direction.
- Does the layered stack interact badly with the existing `blob` wobble keyframes (`main.js:428-432`) that animate `border-radius` on the shell? Border-radius animation on every layer would multiply the paint cost; likely animate one variable and let layers inherit.
