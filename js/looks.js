// How the wall is tiled at each point in the story. See makeLook in wall.js for
// what the fields mean.

import { GLAZE } from './wall.js'

const { cobalt, red, amber, green, white, ochre, manganese } = GLAZE
const ridge = '#fbf9f2' // unglazed raised outline

export const LOOKS = {
  // The wall before anyone touches it: plain white tiles, one painted.
  cover: { pattern: 0, gloss: 0.7, rosR: 0.41, rosGlow: 1 },

  // Blue-and-white patchwork, every tile its own design.
  title: { pattern: 1, variety: 1, c1: cobalt, c2: '#3a62cf', c3: '#93abe6', c4: white, line: ridge, breathe: 1 },

  // Behind the note: quatrefoils in cobalt and ochre.
  note: { pattern: 2, c1: cobalt, c2: ochre, c3: '#3a62cf', line: ridge, breathe: 0.6, seed: 2 },

  // One glaze per ingredient.
  gin: { pattern: 1, c1: cobalt, c2: '#3a62cf', c3: '#8ea6e4', line: ridge, breathe: 1, rosR: 1.2, seed: 3 },
  campari: { pattern: 2, c1: red, c2: '#e6693a', c3: '#8f1d1f', line: ridge, breathe: 1, rosR: 1.2, seed: 4 },
  sherry: { pattern: 3, c1: amber, c2: '#efc452', c3: '#7c4215', line: ridge, breathe: 1, rosR: 1.2, seed: 5 },
  stgermain: { pattern: 4, c1: green, c2: '#8fc487', c3: '#eccd4f', c4: '#cfe3b4', line: ridge, breathe: 1, rosR: 1.2, seed: 6 },
  saline: { pattern: 5, c1: '#9fb4d6', c2: '#c4d2e8', c3: '#5f7fc4', line: ridge, breathe: 0.8, rosR: 1.2, seed: 7 },

  // One whirlpool painted across all the tiles, turned by the stirring. Its reds
  // come from how far the drink has been stirred (see design in shaders.js).
  stir: { pattern: 7, c3: ochre, line: ridge, rosR: 1.2, rosGlow: 1, seed: 8 },

  // Back at the bar for the strain: the four glazes together, still wet.
  strain: { pattern: 3, variety: 1, c1: red, c2: amber, c3: cobalt, c4: green, line: ridge, breathe: 1, rosR: 1.2, rosGlow: 1, seed: 10 },

  // Rosemary: the star tile in ochre and gold, so the sprig is the only green on the wall.
  garnish: { pattern: 1, c1: ochre, c2: '#efc452', c3: '#f3dc9a', line: ridge, breathe: 1, rosR: 1.2, rosGlow: 1, seed: 11 },

  // Fired: every colour at once, outlines painted in manganese.
  toast: { pattern: 6, variety: 1, c1: cobalt, c2: '#e2622b', c3: '#f0c23e', c4: green, line: manganese, raised: 0, lineW: 0.024, breathe: 1, rosR: 1.2, rosGlow: 1, seed: 9 },

  // Behind the recipe card: the fired wall, held still.
  recipe: { pattern: 6, variety: 1, c1: cobalt, c2: '#e2622b', c3: '#f0c23e', c4: green, line: manganese, raised: 0, lineW: 0.024, breathe: 0.5, rosR: 0, seed: 9 },
}
