window.MOTION_SHOTS = [
  {
    "id": "gallery-primitives",
    "title": "Gallery · Primitives",
    "subtitle": "Button, IconButton and form field feedback",
    "url": "/?ui&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 980
    },
    "image": "shots/gallery-primitives.png",
    "markers": [
      {
        "title": "Button press & hover",
        "desc": "Buttons keep the fast color transition and now press to scale 0.98 with a 1px settle.",
        "recipe": "R-PRESS · R-STATE",
        "x": 2.22,
        "y": 14.8,
        "w": 95.56,
        "h": 3.27
      },
      {
        "title": "Button loading state",
        "desc": "Label fades out in 80ms while the shared spinner pops in from 0.85 in 120ms.",
        "recipe": "R-SPINNER",
        "x": 25.27,
        "y": 14.8,
        "w": 5.21,
        "h": 3.27
      },
      {
        "title": "IconButton press",
        "desc": "Compact icon buttons press to 0.92 and keep the shared 120ms color transition.",
        "recipe": "R-PRESS",
        "x": 2.22,
        "y": 39.23,
        "w": 95.56,
        "h": 2.86
      },
      {
        "title": "Field validation entrance",
        "desc": "Error text slides 4px and fades in over 120ms; invalid border transitions with it.",
        "recipe": "R-FIELD",
        "x": 50.42,
        "y": 63.21,
        "w": 23.26,
        "h": 1.68
      }
    ]
  },
  {
    "id": "gallery-select",
    "title": "Gallery · Select menu",
    "subtitle": "Trigger, dropdown, options and checkmark",
    "url": "/?ui&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 820
    },
    "image": "shots/gallery-select.png",
    "markers": [
      {
        "title": "Trigger and caret",
        "desc": "Trigger background, border and caret rotation transition over 120ms.",
        "recipe": "R-STATE · R-ICON",
        "x": 2.22,
        "y": 47.99,
        "w": 23.26,
        "h": 3.9
      },
      {
        "title": "Menu entrance and exit",
        "desc": "Menu fades, scales from 0.98 and rises 4px over 120ms; closing runs an 80ms fade first.",
        "recipe": "R-MENU",
        "x": 2.22,
        "y": 52.38,
        "w": 23.26,
        "h": 10.73
      },
      {
        "title": "Option highlight",
        "desc": "Option colors transition at 120ms; active press settles to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 2.57,
        "y": 52.99,
        "w": 22.57,
        "h": 3.17
      },
      {
        "title": "Selected check",
        "desc": "The check icon pops in from 0.85 to 1 over 120ms.",
        "recipe": "R-ICON",
        "x": 2.57,
        "y": 52.99,
        "w": 22.57,
        "h": 3.17
      }
    ]
  },
  {
    "id": "gallery-dialog",
    "title": "Gallery · Native dialog",
    "subtitle": "Panel rise, backdrop fade and exit choreography",
    "url": "/?ui&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/gallery-dialog.png",
    "markers": [
      {
        "title": "Dialog surface and backdrop",
        "desc": "Panel rises 8px and scales from 0.98 over 180ms; backdrop fades in 120ms. Closing animates 120ms before close().",
        "recipe": "R-DIALOG · R-SCRIM",
        "x": 34.03,
        "y": 37.23,
        "w": 31.94,
        "h": 25.53
      },
      {
        "title": "Dialog close button",
        "desc": "Close uses IconButton compact press feedback and fast color transition.",
        "recipe": "R-PRESS",
        "x": 63.4,
        "y": 38.23,
        "w": 1.94,
        "h": 3.11
      },
      {
        "title": "Dialog footer actions",
        "desc": "Buttons share press/hover feedback; focus returns after the exit finishes.",
        "recipe": "R-PRESS",
        "x": 34.1,
        "y": 56.43,
        "w": 31.81,
        "h": 6.22
      }
    ]
  },
  {
    "id": "gallery-controls",
    "title": "Gallery · View switch and menu",
    "subtitle": "Segmented switch and shared CSS menu pattern",
    "url": "/?ui&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 1080
    },
    "image": "shots/gallery-controls.png",
    "markers": [
      {
        "title": "ViewSwitch active segment",
        "desc": "Active segment scales to 1.08 and background/color transition over 120ms.",
        "recipe": "R-INDICATOR",
        "x": 2.22,
        "y": 5.05,
        "w": 4.17,
        "h": 2.78
      },
      {
        "title": "Shared menu recipe",
        "desc": "The .ui-menu pattern fades and scales in over 120ms; exit takes 80ms.",
        "recipe": "R-MENU",
        "x": 2.22,
        "y": 88.98,
        "w": 15.28,
        "h": 11.02
      },
      {
        "title": "Selected menu item",
        "desc": "Selected item background transitions at 120ms; press settles to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 2.57,
        "y": 91.85,
        "w": 14.58,
        "h": 2.41
      }
    ]
  },
  {
    "id": "gallery-recipes",
    "title": "Gallery · Shared recipes",
    "subtitle": "Spinner, skeleton, icon swap and transient success",
    "url": "/?ui&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 820
    },
    "image": "shots/gallery-recipes.png",
    "markers": [
      {
        "title": "Shared spinner",
        "desc": "One 900ms rotation replaces eight duplicated spinner keyframes, including the old 720ms button spin.",
        "recipe": "R-SPINNER",
        "x": 2.17,
        "y": 76.91,
        "w": 0.67,
        "h": 1.17
      },
      {
        "title": "Shared skeleton",
        "desc": "Fades in after 120ms and sweeps a transform-only highlight every 1440ms.",
        "recipe": "R-SKELETON",
        "x": 4.72,
        "y": 76.28,
        "w": 8.33,
        "h": 2.44
      },
      {
        "title": "IconSwap and label swap",
        "desc": "Icon crossfades and pops from 0.85 to 1 over 120ms when the state changes.",
        "recipe": "R-ICON",
        "x": 13.61,
        "y": 75.55,
        "w": 5.72,
        "h": 3.9
      },
      {
        "title": "Transient success hold",
        "desc": "useTransientState shows the check state, holds 1400ms, then restores in 120ms.",
        "recipe": "R-SUCCESS",
        "x": 19.89,
        "y": 75.55,
        "w": 4.42,
        "h": 3.9
      },
      {
        "title": "Panel recipe",
        "desc": "120ms fade with 4px rise for inline panels, steps and empty states.",
        "recipe": "R-PANEL",
        "x": 2.22,
        "y": 80.91,
        "w": 6.05,
        "h": 2.32
      },
      {
        "title": "Banner recipe",
        "desc": "120ms fade/slide in and 80ms exit for inline errors and notices.",
        "recipe": "R-BANNER",
        "x": 8.83,
        "y": 80.91,
        "w": 6.7,
        "h": 2.32
      },
      {
        "title": "List item recipe",
        "desc": "120ms fade with 4px rise; exit runs in 80ms.",
        "recipe": "R-LIST",
        "x": 16.09,
        "y": 80.91,
        "w": 7.33,
        "h": 2.32
      }
    ]
  },
  {
    "id": "app-workspace",
    "title": "App shell · Workspace",
    "subtitle": "Title bar, tree rows, editor tab and profile chip",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-workspace.png",
    "markers": [
      {
        "title": "Title bar buttons",
        "desc": "Hover, focus and active colors use the shared 120ms state transition.",
        "recipe": "R-STATE",
        "x": 92.57,
        "y": 0.33,
        "w": 2.36,
        "h": 2.89
      },
      {
        "title": "Explorer control press",
        "desc": "Shared IconButton compact press and color transitions.",
        "recipe": "R-PRESS",
        "x": 14.44,
        "y": 3.94,
        "w": 1.94,
        "h": 3.11
      },
      {
        "title": "Tree row hover and press",
        "desc": "Rows use 120ms background/border/color transitions and a 0.98 active press.",
        "recipe": "R-STATE · R-PRESS",
        "x": 0.97,
        "y": 20.56,
        "w": 15,
        "h": 2.89
      },
      {
        "title": "Editor tab state",
        "desc": "Tab background, border, color and opacity transition over 120ms; active press scales 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 17.36,
        "y": 3.94,
        "w": 8.59,
        "h": 3.11
      },
      {
        "title": "Profile chip",
        "desc": "Button press, avatar fade-in and copied-code success state share the motion tokens.",
        "recipe": "R-PRESS · R-SUCCESS",
        "x": 0.56,
        "y": 97.17,
        "w": 6.94,
        "h": 2.67
      }
    ]
  },
  {
    "id": "app-profile-menu",
    "title": "App shell · Profile menu",
    "subtitle": "Portal menu and rotating chevron",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-profile-menu.png",
    "markers": [
      {
        "title": "Profile trigger and chevron",
        "desc": "Chevron rotates 180° over 120ms; trigger keeps press feedback.",
        "recipe": "R-ICON · R-PRESS",
        "x": 0.56,
        "y": 97.17,
        "w": 6.94,
        "h": 2.67
      },
      {
        "title": "Profile menu popover",
        "desc": "Fades and scales from 0.98 with a 4px rise over 120ms; exit fades in 80ms.",
        "recipe": "R-MENU",
        "x": 0.56,
        "y": 83.22,
        "w": 18.06,
        "h": 12.78
      },
      {
        "title": "Menu item states",
        "desc": "Item highlight colors transition at 120ms; press scales to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 0.9,
        "y": 83.78,
        "w": 17.36,
        "h": 3.56
      }
    ]
  },
  {
    "id": "app-command-palette",
    "title": "App shell · Command palette",
    "subtitle": "Backdrop, dialog surface and result rows",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-command-palette.png",
    "markers": [
      {
        "title": "Backdrop fade",
        "desc": "Backdrop fades in over 120ms and fades out over 80ms on dismissal.",
        "recipe": "R-SCRIM",
        "x": 0,
        "y": 3.56,
        "w": 100,
        "h": 96.44
      },
      {
        "title": "Palette surface",
        "desc": "Surface rises 8px and scales from 0.98 over 180ms; closing fades out in 120ms.",
        "recipe": "R-DIALOG",
        "x": 27.78,
        "y": 15.56,
        "w": 44.44,
        "h": 70
      },
      {
        "title": "Palette search field",
        "desc": "Focus, background and border state transition over 120ms.",
        "recipe": "R-FIELD",
        "x": 27.85,
        "y": 15.67,
        "w": 44.31,
        "h": 5.33
      },
      {
        "title": "Active result row",
        "desc": "Result highlight transitions over 120ms; no movement per keystroke.",
        "recipe": "R-STATE",
        "x": 28.4,
        "y": 21.89,
        "w": 43.19,
        "h": 4.44
      }
    ]
  },
  {
    "id": "app-settings-dialog",
    "title": "App shell · Settings dialog",
    "subtitle": "Native dialog, settings shell and search",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-settings-dialog.png",
    "markers": [
      {
        "title": "Settings dialog and backdrop",
        "desc": "Native dialog uses the shared 180ms rise/scale and 120ms backdrop fade; exit animates 120ms.",
        "recipe": "R-DIALOG · R-SCRIM",
        "x": 11.11,
        "y": 3.33,
        "w": 77.78,
        "h": 93.33
      },
      {
        "title": "Settings navigation",
        "desc": "Nav buttons transition colors at 120ms and press to 0.98; search jumps scroll smoothly and flash the row.",
        "recipe": "R-STATE · R-PRESS · R-FLASH",
        "x": 12.01,
        "y": 11.67,
        "w": 12.71,
        "h": 3.56
      },
      {
        "title": "Settings search field",
        "desc": "Input background, border and focus ring transition over 120ms.",
        "recipe": "R-FIELD",
        "x": 12.01,
        "y": 4.78,
        "w": 12.71,
        "h": 3.56
      },
      {
        "title": "Setting rows and toggles",
        "desc": "Row hover, toggle track/thumb and value changes use shared 120ms transitions; transient feedback holds 1400ms.",
        "recipe": "R-STATE · R-CONTROL",
        "x": 30.9,
        "y": 72.35,
        "w": 52.64,
        "h": 7.5
      }
    ]
  },
  {
    "id": "app-theme-maker",
    "title": "App shell · Theme maker",
    "subtitle": "Floating panel, tabs and panel controls",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-theme-maker.png",
    "markers": [
      {
        "title": "Theme maker floating panel",
        "desc": "Panel fades and slides 8px in over 180ms; exit fades in 120ms without animating app layout.",
        "recipe": "R-FLOAT",
        "x": 69.03,
        "y": 28.72,
        "w": 29.86,
        "h": 69.5
      },
      {
        "title": "Panel header controls",
        "desc": "IconButton compact press and shared hover colors.",
        "recipe": "R-PRESS",
        "x": 91.32,
        "y": 29.72,
        "w": 1.94,
        "h": 3.11
      },
      {
        "title": "Generate / Customize tabs",
        "desc": "Tab buttons transition colors at 120ms; active state presses to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 69.1,
        "y": 33.83,
        "w": 29.72,
        "h": 4.11
      },
      {
        "title": "Panel inputs and validation",
        "desc": "Input focus and invalid border transition at 120ms; error text slides/fades in 120ms.",
        "recipe": "R-FIELD",
        "x": 69.93,
        "y": 55.94,
        "w": 26.06,
        "h": 1.78
      }
    ]
  },
  {
    "id": "app-theme-popover",
    "title": "App shell · Theme color picker",
    "subtitle": "Anchored color popover from a swatch",
    "url": "/?preview=app&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/app-theme-popover.png",
    "markers": [
      {
        "title": "Color popover",
        "desc": "Fades and scales from 0.97 with a 4px offset over 120ms; exit fades in 80ms.",
        "recipe": "R-MENU",
        "x": 82.29,
        "y": 39.44,
        "w": 15.28,
        "h": 31.11
      },
      {
        "title": "Base floating panel",
        "desc": "Theme maker panel uses the shared 180ms entrance and 120ms exit.",
        "recipe": "R-FLOAT",
        "x": 69.03,
        "y": 22.67,
        "w": 29.86,
        "h": 75.56
      }
    ]
  },
  {
    "id": "settings-appearance",
    "title": "Settings · Appearance",
    "subtitle": "Navigation, theme cards, toggles and sliders",
    "url": "/?preview=settings&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/settings-appearance.png",
    "markers": [
      {
        "title": "Settings navigation",
        "desc": "Sidebar buttons transition at 120ms; active state presses to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 11.18,
        "y": 3.44,
        "w": 14.44,
        "h": 93.11
      },
      {
        "title": "Toggle rows",
        "desc": "Toggle thumb/track and row colors transition over 120ms.",
        "recipe": "R-CONTROL · R-STATE",
        "x": 30.9,
        "y": 72.35,
        "w": 52.64,
        "h": 7.5
      },
      {
        "title": "Theme cards",
        "desc": "Card hover/active border and background transition at 120ms; selected checks pop in from 0.85.",
        "recipe": "R-STATE · R-ICON",
        "x": 32.01,
        "y": 28.22,
        "w": 16.43,
        "h": 11.3
      }
    ]
  },
  {
    "id": "settings-appearance-controls",
    "title": "Settings · Interface controls",
    "subtitle": "Sliders, value readouts and font preview",
    "url": "/?preview=settings&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/settings-appearance-controls.png",
    "markers": [
      {
        "title": "Sliders and value readouts",
        "desc": "Range control hover/drag colors transition at 120ms; discrete value text uses the 80ms value crossfade.",
        "recipe": "R-CONTROL · R-VALUE",
        "x": 30.9,
        "y": 67.3,
        "w": 52.64,
        "h": 7.5
      },
      {
        "title": "Toggles and option rows",
        "desc": "Track, thumb and row colors transition at 120ms; pressed feedback stays subtle.",
        "recipe": "R-CONTROL · R-STATE",
        "x": 30.9,
        "y": 27.02,
        "w": 52.64,
        "h": 7.5
      },
      {
        "title": "Font preview",
        "desc": "Font change preview crossfades over 100ms using the value recipe; layout stays fixed.",
        "recipe": "R-VALUE",
        "x": 32.01,
        "y": 59.41,
        "w": 50.42,
        "h": 6.11
      }
    ]
  },
  {
    "id": "settings-search",
    "title": "Settings · Search dropdown",
    "subtitle": "Results menu anchored to search input",
    "url": "/?preview=settings&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/settings-search.png",
    "markers": [
      {
        "title": "Search input",
        "desc": "Focus background, border and ring transition over 120ms.",
        "recipe": "R-FIELD",
        "x": 12.01,
        "y": 4.78,
        "w": 12.71,
        "h": 3.56
      },
      {
        "title": "Settings search menu",
        "desc": "Results fade and scale from 0.98 over 120ms; exit fades in 80ms.",
        "recipe": "R-MENU",
        "x": 12.01,
        "y": 8.78,
        "w": 12.71,
        "h": 37.56
      },
      {
        "title": "Search result rows",
        "desc": "Result background and border transition at 120ms without changing layout.",
        "recipe": "R-STATE",
        "x": 12.36,
        "y": 9.33,
        "w": 12.01,
        "h": 5.89
      }
    ]
  },
  {
    "id": "settings-narrow-drawer",
    "title": "Settings · Narrow drawer",
    "subtitle": "Mobile navigation scrim and slide-in panel",
    "url": "/?preview=settings&theme=modern&width=760",
    "viewport": {
      "width": 760,
      "height": 900
    },
    "image": "shots/settings-narrow-drawer.png",
    "markers": [
      {
        "title": "Drawer toggle",
        "desc": "Icon button press and hover feedback at 120ms.",
        "recipe": "R-PRESS",
        "x": 3.55,
        "y": 2.33,
        "w": 3.68,
        "h": 3.11
      },
      {
        "title": "Backdrop scrim",
        "desc": "Scrim fades in over 120ms; closes with an 80ms fade.",
        "recipe": "R-SCRIM",
        "x": 2.5,
        "y": 1.44,
        "w": 95,
        "h": 97.11
      },
      {
        "title": "Narrow settings drawer",
        "desc": "Drawer slides and fades over 180ms; closes over 120ms.",
        "recipe": "R-DRAWER",
        "x": 2.5,
        "y": 1.44,
        "w": 36.84,
        "h": 97.11
      }
    ]
  },
  {
    "id": "settings-remote",
    "title": "Settings · Remote",
    "subtitle": "Remote cards, copy actions and alerts",
    "url": "/?preview=settings&category=remote&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/settings-remote.png",
    "markers": [
      {
        "title": "Native dialog · pending connection",
        "desc": "The native Dialog rises 8px and scales from 0.98 over 180ms; backdrop fades 120ms. Closing fades out 120ms before close().",
        "recipe": "R-DIALOG · R-SCRIM",
        "x": 11.11,
        "y": 3.33,
        "w": 77.78,
        "h": 93.33
      },
      {
        "title": "Dialog actions",
        "desc": "Reject/Allow buttons use shared press scale, hover colors and loading states.",
        "recipe": "R-PRESS · R-SPINNER",
        "x": 12.01,
        "y": 91.67,
        "w": 12.71,
        "h": 3.56
      },
      {
        "title": "Remote route cards",
        "desc": "Route rows and copy buttons transition at 120ms; copy state holds 1400ms.",
        "recipe": "R-SUCCESS · R-STATE",
        "x": 32.01,
        "y": 16,
        "w": 40,
        "h": 7.89
      },
      {
        "title": "Copy button feedback",
        "desc": "Label swaps between Copy and Copied using the 1400ms transient hold.",
        "recipe": "R-SUCCESS",
        "x": 67.64,
        "y": 20.22,
        "w": 1.94,
        "h": 3.11
      }
    ]
  },
  {
    "id": "github",
    "title": "GitHub panel",
    "subtitle": "Busy spinners, select, branches and buttons",
    "url": "/?preview=github&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/github.png",
    "markers": [
      {
        "title": "Refresh spinner",
        "desc": "Busy icon swaps to the shared 900ms spinner with a 120ms icon transition.",
        "recipe": "R-SPINNER · R-ICON",
        "x": 96.94,
        "y": 1.06,
        "w": 1.94,
        "h": 3.11
      },
      {
        "title": "Branch select",
        "desc": "Trigger, caret and menu use shared field/menu recipes at 120ms/80ms.",
        "recipe": "R-MENU · R-STATE",
        "x": 8.33,
        "y": 15.39,
        "w": 50.17,
        "h": 3.56
      },
      {
        "title": "New branch input",
        "desc": "Invalid border and error text slide/fade in over 120ms.",
        "recipe": "R-FIELD",
        "x": 59.13,
        "y": 15.5,
        "w": 30.53,
        "h": 3.33
      },
      {
        "title": "Commit button",
        "desc": "Press scales 0.98; busy state fades label to spinner; success holds check 1400ms.",
        "recipe": "R-PRESS · R-SPINNER · R-SUCCESS",
        "x": 8.33,
        "y": 55.44,
        "w": 83.33,
        "h": 3.56
      },
      {
        "title": "Banners and notices",
        "desc": "Inline GitHub errors and notices enter with the shared 120ms/4px banner recipe.",
        "recipe": "R-BANNER",
        "x": 8.33,
        "y": 6.67,
        "w": 83.33,
        "h": 4.5
      }
    ]
  },
  {
    "id": "issues-list",
    "title": "Issues · List",
    "subtitle": "View switch, filters and rows",
    "url": "/?preview=issues&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/issues-list.png",
    "markers": [
      {
        "title": "List / grid switch",
        "desc": "Active segment scales to 1.08 and transitions colors over 120ms.",
        "recipe": "R-INDICATOR",
        "x": 87.5,
        "y": 8,
        "w": 4.17,
        "h": 3.33
      },
      {
        "title": "Repository filter",
        "desc": "Select trigger, caret and menu use shared 120ms / 80ms recipes.",
        "recipe": "R-MENU · R-STATE",
        "x": 8.33,
        "y": 12.67,
        "w": 18.06,
        "h": 3.56
      },
      {
        "title": "Issue rows",
        "desc": "Issue rows and actions use 120ms state transitions; appended rows rise 4px.",
        "recipe": "R-LIST · R-STATE",
        "x": 8.33,
        "y": 18,
        "w": 83.33,
        "h": 9.65
      },
      {
        "title": "Filter toolbar",
        "desc": "Repository select and search field use shared 120ms field/menu recipes; filtered lists crossfade without stagger.",
        "recipe": "R-FIELD · R-MENU",
        "x": 8.33,
        "y": 12.67,
        "w": 83.33,
        "h": 5.33
      }
    ]
  },
  {
    "id": "issues-grid",
    "title": "Issues · Grid view",
    "subtitle": "Grid toggle and compact issue cards",
    "url": "/?preview=issues&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/issues-grid.png",
    "markers": [
      {
        "title": "Grid switch active state",
        "desc": "Switch selection moves/scales within 120ms.",
        "recipe": "R-INDICATOR",
        "x": 87.5,
        "y": 8,
        "w": 4.17,
        "h": 3.33
      },
      {
        "title": "Grid issue card",
        "desc": "Hover/focus action icons fade and translate at 120ms; card colors transition too.",
        "recipe": "R-STATE · R-LIST",
        "x": 8.33,
        "y": 18,
        "w": 20.42,
        "h": 17.31
      }
    ]
  },
  {
    "id": "issues-dialog",
    "title": "Issues · Start chat dialog",
    "subtitle": "Dialog overlays and selectable choice cards",
    "url": "/?preview=issues&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/issues-dialog.png",
    "markers": [
      {
        "title": "Issue chat dialog",
        "desc": "Native dialog uses shared 180ms surface entrance, 120ms backdrop fade and 120ms exit.",
        "recipe": "R-DIALOG · R-SCRIM",
        "x": 34.03,
        "y": 21.48,
        "w": 31.94,
        "h": 57.03
      },
      {
        "title": "Choice cards",
        "desc": "Selected card border/background transitions at 120ms; check pops from 0.85.",
        "recipe": "R-STATE · R-ICON",
        "x": 35.21,
        "y": 32.29,
        "w": 29.58,
        "h": 5.83
      },
      {
        "title": "Dialog actions",
        "desc": "Buttons use shared press and hover transitions.",
        "recipe": "R-PRESS",
        "x": 34.1,
        "y": 72.18,
        "w": 31.81,
        "h": 6.22
      }
    ]
  },
  {
    "id": "plugins-installed",
    "title": "Plugins · Installed",
    "subtitle": "Sidebar tabs, filters and plugin cards",
    "url": "/?preview=plugins&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/plugins-installed.png",
    "markers": [
      {
        "title": "Section tabs",
        "desc": "Tab buttons transition background/border/color over 120ms and press to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 0.83,
        "y": 9.11,
        "w": 14.1,
        "h": 7.56
      },
      {
        "title": "Type / tag filters",
        "desc": "Filter chips and type tabs use the shared 120ms indicator and press feedback.",
        "recipe": "R-INDICATOR · R-PRESS",
        "x": 0.83,
        "y": 20.89,
        "w": 14.1,
        "h": 6.67
      },
      {
        "title": "Plugin cards",
        "desc": "Card hover borders and backgrounds transition at 120ms; removed items fade out in 80ms.",
        "recipe": "R-STATE · R-LIST",
        "x": 17.5,
        "y": 11.78,
        "w": 80.83,
        "h": 8.89
      },
      {
        "title": "Enable / disable toggle",
        "desc": "Label and state colors crossfade at 120ms with a small check pop.",
        "recipe": "R-STATE · R-ICON",
        "x": 87.85,
        "y": 14.67,
        "w": 4.58,
        "h": 3.11
      },
      {
        "title": "Install / toggle actions",
        "desc": "Buttons keep press feedback; busy icons use the shared spinner and successful installs hold a check for 1400ms.",
        "recipe": "R-PRESS · R-SPINNER · R-SUCCESS",
        "x": 87.85,
        "y": 14.67,
        "w": 9.58,
        "h": 3.11
      }
    ]
  },
  {
    "id": "plugins-marketplace",
    "title": "Plugins · Marketplace",
    "subtitle": "Marketplace tab, loading/empty states and cards",
    "url": "/?preview=plugins&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/plugins-marketplace.png",
    "markers": [
      {
        "title": "Active marketplace tab",
        "desc": "Active tab background/border transitions at 120ms; press scales to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 0.83,
        "y": 13.11,
        "w": 14.1,
        "h": 3.56
      },
      {
        "title": "Empty / error state",
        "desc": "Empty and error panels enter with the shared 120ms panel fade and 4px rise.",
        "recipe": "R-PANEL",
        "x": 17.5,
        "y": 11.78,
        "w": 80.83,
        "h": 19.83
      },
      {
        "title": "Refresh marketplace button",
        "desc": "IconButton busy state swaps to the shared spinner; press feedback scales to 0.98.",
        "recipe": "R-SPINNER · R-PRESS",
        "x": 72.99,
        "y": 7.22,
        "w": 1.94,
        "h": 3.11
      },
      {
        "title": "Grid / list switch",
        "desc": "ViewSwitch active segment scales to 1.08 and colors transition over 120ms.",
        "recipe": "R-INDICATOR",
        "x": 94.17,
        "y": 7.11,
        "w": 4.17,
        "h": 3.33
      }
    ]
  },
  {
    "id": "agents-workspace",
    "title": "Agents · Workspace",
    "subtitle": "Sidebar rows, status dots, transcript and composer",
    "url": "/?preview=agents&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/agents-workspace.png",
    "markers": [
      {
        "title": "Sidebar shell",
        "desc": "Sidebar visibility and rows use shared state/sidebar transitions.",
        "recipe": "R-SIDEBAR · R-STATE",
        "x": 0,
        "y": 0,
        "w": 17.92,
        "h": 100
      },
      {
        "title": "Project and thread rows",
        "desc": "Project, thread and active rows transition colors over 120ms; disclosure chevrons rotate at 120ms.",
        "recipe": "R-STATE · R-ICON",
        "x": 2.5,
        "y": 19,
        "w": 14.31,
        "h": 4
      },
      {
        "title": "Thread row active state",
        "desc": "Thread selection highlight and press feedback transition at 120ms.",
        "recipe": "R-STATE · R-PRESS",
        "x": 3.89,
        "y": 23,
        "w": 12.92,
        "h": 4
      },
      {
        "title": "Chat top bar and pickers",
        "desc": "Model, mode and branch triggers open shared 120ms/80ms popovers.",
        "recipe": "R-MENU",
        "x": 17.92,
        "y": 0,
        "w": 82.08,
        "h": 5.33
      },
      {
        "title": "Transcript entries",
        "desc": "New transcript blocks fade/rise 4px at 120ms; streaming tokens stay still.",
        "recipe": "R-LIST",
        "x": 25.62,
        "y": 5.33,
        "w": 66.67,
        "h": 41.11
      },
      {
        "title": "Composer and send button",
        "desc": "Composer focus outline transitions at 120ms; send/stop and attachments use shared press and icon swaps.",
        "recipe": "R-CONTROL · R-ICON",
        "x": 27.85,
        "y": 79.78,
        "w": 62.22,
        "h": 14
      },
      {
        "title": "Send / stop control",
        "desc": "Button state changes and press feedback use shared Button/IconButton motion.",
        "recipe": "R-PRESS",
        "x": 87.22,
        "y": 89.22,
        "w": 2.22,
        "h": 3.56
      }
    ]
  },
  {
    "id": "agents-model-picker",
    "title": "Agents · Model picker",
    "subtitle": "Anchored model popover and selectable rows",
    "url": "/?preview=agents&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/agents-model-picker.png",
    "markers": [
      {
        "title": "Model popover",
        "desc": "Fades and scales from 0.98 with a 4px rise over 120ms; exit fades in 80ms.",
        "recipe": "R-MENU",
        "x": 40.83,
        "y": 41.67,
        "w": 45.83,
        "h": 46.67
      },
      {
        "title": "Model option rows",
        "desc": "Result rows transition hover/selected colors at 120ms without layout shifts.",
        "recipe": "R-STATE · R-VALUE",
        "x": 44.79,
        "y": 47.11,
        "w": 26.94,
        "h": 4.33
      },
      {
        "title": "Variant column",
        "desc": "Variant choices use the same 120ms selected-state feedback.",
        "recipe": "R-STATE",
        "x": 73.33,
        "y": 49.22,
        "w": 12.71,
        "h": 3.56
      }
    ]
  },
  {
    "id": "agents-row-menu",
    "title": "Agents · Thread row menu",
    "subtitle": "Row context menu action",
    "url": "/?preview=agents&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/agents-row-menu.png",
    "markers": [
      {
        "title": "Thread row menu",
        "desc": "Fades and scales in over 120ms with a 4px rise; exit fades in 80ms.",
        "recipe": "R-MENU",
        "x": 14.74,
        "y": 27.44,
        "w": 12.5,
        "h": 10.78
      },
      {
        "title": "Row menu items",
        "desc": "Menu item hover colors transition over 120ms and press scales to 0.98.",
        "recipe": "R-STATE · R-PRESS",
        "x": 15.08,
        "y": 28,
        "w": 11.81,
        "h": 2.89
      }
    ]
  },
  {
    "id": "agents-narrow-drawer",
    "title": "Agents · Narrow drawer",
    "subtitle": "Phone-width workspace drawer and scrim",
    "url": "/?preview=agents&theme=modern&width=760",
    "viewport": {
      "width": 760,
      "height": 900
    },
    "image": "shots/agents-narrow-drawer.png",
    "markers": [
      {
        "title": "Narrow projects drawer",
        "desc": "Slides over from the left over 180ms with a 120ms scrim; close reverses the motion.",
        "recipe": "R-DRAWER",
        "x": 0,
        "y": 0,
        "w": 100,
        "h": 100
      },
      {
        "title": "Drawer project rows",
        "desc": "Project rows transition colors at 120ms and press to 0.98 while the drawer is open.",
        "recipe": "R-STATE · R-PRESS",
        "x": 4.74,
        "y": 20,
        "w": 93.16,
        "h": 4
      }
    ]
  },
  {
    "id": "build-step1",
    "title": "Build wizard · Step 1",
    "subtitle": "Step panel, target cards and footer progress",
    "url": "/?preview=build&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/build-step1.png",
    "markers": [
      {
        "title": "Step panel entrance",
        "desc": "Each step fades and rises 4px over 120ms with the shared panel recipe.",
        "recipe": "R-PANEL",
        "x": 31.25,
        "y": 34.92,
        "w": 37.5,
        "h": 29.71
      },
      {
        "title": "Option cards",
        "desc": "Option hover, selected border/check and active press use shared 120ms motion.",
        "recipe": "R-STATE · R-PRESS · R-ICON",
        "x": 31.25,
        "y": 39.3,
        "w": 18.47,
        "h": 12.22
      },
      {
        "title": "Wizard progress bar",
        "desc": "Progress fill uses transform scaleX with a 180ms transition instead of width animation.",
        "recipe": "R-PROGRESS",
        "x": 0,
        "y": 93.44,
        "w": 100,
        "h": 1.78
      },
      {
        "title": "Step counter",
        "desc": "Counter text uses an 80ms discrete crossfade when the step changes.",
        "recipe": "R-VALUE",
        "x": 49.03,
        "y": 96.28,
        "w": 1.94,
        "h": 1.78
      }
    ]
  },
  {
    "id": "build-step2",
    "title": "Build wizard · Step 2",
    "subtitle": "Text inputs, options and progress advance",
    "url": "/?preview=build&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/build-step2.png",
    "markers": [
      {
        "title": "Large text inputs",
        "desc": "Focus border/background transitions over 120ms; invalid errors slide/fade in 120ms.",
        "recipe": "R-FIELD",
        "x": 31.25,
        "y": 50.19,
        "w": 37.5,
        "h": 3.56
      },
      {
        "title": "Animated progress fill",
        "desc": "ScaleX fill updates over 180ms; no width layout animation.",
        "recipe": "R-PROGRESS",
        "x": 0,
        "y": 93.44,
        "w": 25,
        "h": 1.78
      },
      {
        "title": "Step panel transition",
        "desc": "Steps enter with 120ms fade + 4px rise and exit in 80ms.",
        "recipe": "R-PANEL",
        "x": 31.25,
        "y": 45.81,
        "w": 37.5,
        "h": 7.93
      },
      {
        "title": "Step counter",
        "desc": "Counter text uses the 80ms discrete value crossfade.",
        "recipe": "R-VALUE",
        "x": 49.03,
        "y": 96.28,
        "w": 1.94,
        "h": 1.78
      }
    ]
  },
  {
    "id": "run-debug",
    "title": "Run & Debug panel",
    "subtitle": "Config rows, breakpoints, frames and scopes",
    "url": "/?preview=run-debug&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 900
    },
    "image": "shots/run-debug.png",
    "markers": [
      {
        "title": "Run panel",
        "desc": "Panel sections and collision feedback use shared banner/panel entrances.",
        "recipe": "R-PANEL · R-BANNER",
        "x": 0,
        "y": 0,
        "w": 100,
        "h": 100
      },
      {
        "title": "Config rows",
        "desc": "Config hover/selection colors transition at 120ms with active press.",
        "recipe": "R-STATE · R-PRESS",
        "x": 23.68,
        "y": 11.11,
        "w": 52.64,
        "h": 5
      },
      {
        "title": "Selected call frame",
        "desc": "Selection highlight transitions at 120ms.",
        "recipe": "R-STATE",
        "x": 23.68,
        "y": 49.22,
        "w": 52.64,
        "h": 4
      },
      {
        "title": "Scope / variable disclosure",
        "desc": "Chevrons transition at 120ms; expansion content fades/rises 4px.",
        "recipe": "R-DISCLOSURE · R-ICON",
        "x": 23.68,
        "y": 62.22,
        "w": 52.64,
        "h": 9.89
      },
      {
        "title": "Breakpoint rows",
        "desc": "New rows fade in / removed rows fade out over 120ms/80ms.",
        "recipe": "R-LIST",
        "x": 23.68,
        "y": 37.11,
        "w": 52.64,
        "h": 3.56
      }
    ]
  },
  {
    "id": "debug-console",
    "title": "Debug console",
    "subtitle": "Output rows, empty/log swap and evaluate input",
    "url": "/?preview=debug-console&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 700
    },
    "image": "shots/debug-console.png",
    "markers": [
      {
        "title": "Console output area",
        "desc": "Sparse new lines fade in 80ms; rapid output stays unanimated; empty/log swap uses panel fade.",
        "recipe": "R-VALUE · R-PANEL",
        "x": 0,
        "y": 0,
        "w": 100,
        "h": 92.43
      },
      {
        "title": "Output lines",
        "desc": "Newest sparse line fades from 0.5 opacity to full over 80ms.",
        "recipe": "R-VALUE",
        "x": 1.11,
        "y": 1.71,
        "w": 97.78,
        "h": 2.79
      },
      {
        "title": "Evaluate expression input",
        "desc": "Field focus/border transitions over 120ms; inline spinner/check uses shared success motion.",
        "recipe": "R-FIELD · R-SPINNER",
        "x": 1.11,
        "y": 93.71,
        "w": 97.78,
        "h": 4.57
      },
      {
        "title": "Clear console button",
        "desc": "IconButton press feedback; panel/log fade runs 80ms on clear.",
        "recipe": "R-PRESS · R-PANEL",
        "x": 96.39,
        "y": 94,
        "w": 1.94,
        "h": 4
      }
    ]
  },
  {
    "id": "debug-toolbar",
    "title": "Debug toolbar",
    "subtitle": "Floating toolbar controls and active states",
    "url": "/?preview=debug-toolbar&theme=modern",
    "viewport": {
      "width": 1440,
      "height": 620
    },
    "image": "shots/debug-toolbar.png",
    "markers": [
      {
        "title": "Floating debug toolbar",
        "desc": "Toolbar controls use Button/IconButton hover, active, disabled and press transitions.",
        "recipe": "R-PRESS · R-STATE",
        "x": 43.13,
        "y": 86.77,
        "w": 13.75,
        "h": 6.13
      },
      {
        "title": "Continue / pause control",
        "desc": "Icon swap and active states transition over 120ms with press scale 0.92.",
        "recipe": "R-ICON · R-PRESS",
        "x": 43.47,
        "y": 87.58,
        "w": 1.94,
        "h": 4.52
      },
      {
        "title": "Step controls",
        "desc": "Disabled/enabled opacity and active colors transition at 120ms.",
        "recipe": "R-STATE",
        "x": 45.69,
        "y": 87.58,
        "w": 1.94,
        "h": 4.52
      }
    ]
  },
  {
    "id": "remote-error",
    "title": "Remote app · Error state",
    "subtitle": "Connection error entrance and shared base transitions",
    "url": "/src/remote/index.html",
    "viewport": {
      "width": 420,
      "height": 900
    },
    "image": "shots/remote-error.png",
    "markers": [
      {
        "title": "Remote center state",
        "desc": "Remote loading/error content fades in over 120ms with shared tokens.",
        "recipe": "R-PANEL",
        "x": 0,
        "y": 0,
        "w": 100,
        "h": 100
      },
      {
        "title": "Connection error banner",
        "desc": "Errors slide/fade in over 120ms with a 4px rise.",
        "recipe": "R-BANNER",
        "x": 34.39,
        "y": 46.76,
        "w": 31.21,
        "h": 4.53
      }
    ]
  }
];
