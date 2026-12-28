# Delin Brand Kit

Official visual identity assets for **Delin** (`.dln`).

## Brand Story and Geometry

The Delin emblem encodes the language's three signature syntactic primitives in a balanced geometric mark:

- **Twin Slashes (`\\`)**: Two forward-tilted cyan strokes represent Zig-style `\\` zero-escape raw block strings.
- **Delineate Arc (`D`)**: The sweeping outer curve forms the letter **D** (from *delineate*) and evokes explicit `{ ... }` lexical block boundaries.
- **Path-Folding Dot (`.`)**: The centered amber node denotes unquoted `.` key-path folding (`server.http`) inside a deterministic data tree.

## Color Palette

| Role              | Token Name     | Dark Surface | Light Surface | Usage                                            |
| ----------------- | -------------- | ------------ | ------------- | ------------------------------------------------ |
| Primary Surface   | Midnight Slate | `#0F172A`    | `#F8FAFC`     | Badge squircle background and dark-mode contrast |
| Secondary Surface | Cloud White    | `#F8FAFC`    | `#0F172A`     | Primary `D` arc stroke and wordmark typography   |
| Border / Subtle   | Slate Border   | `#334155`    | `#CBD5E1`     | Inner squircle stroke and `.dln` pill outline    |
| Accent Primary    | Sky Cyan       | `#38BDF8`    | `#0284C7`     | Twin `\\` strokes and `.dln` pill label          |
| Accent Secondary  | Path Amber     | `#F59E0B`    | `#D97706`     | Path-folding `.` focal dot                       |

## Asset Inventory

| File                                         | ViewBox       | Intended Use                                                |
| -------------------------------------------- | ------------- | ----------------------------------------------------------- |
| [logo-dark.svg](logo-dark.svg)               | `0 0 128 128` | App icon and badge on dark backgrounds                      |
| [logo-light.svg](logo-light.svg)             | `0 0 128 128` | App icon and badge on light backgrounds                     |
| [mark-dark.svg](mark-dark.svg)               | `16 24 92 80` | Transparent symbol mark for dark headers and navigation     |
| [mark-light.svg](mark-light.svg)             | `16 24 92 80` | Transparent symbol mark for light headers and navigation    |
| [wordmark-dark.svg](wordmark-dark.svg)       | `0 0 360 96`  | Horizontal lockup with `.dln` pill for dark documentation   |
| [wordmark-light.svg](wordmark-light.svg)     | `0 0 360 96`  | Horizontal lockup with `.dln` pill for light documentation  |
| [favicon.svg](favicon.svg)                   | `0 0 128 128` | Browser tab icon with heavier stroke weights for 16px scale |

## Usage Guidelines

- Pair [wordmark-dark.svg](wordmark-dark.svg) and [wordmark-light.svg](wordmark-light.svg) in Markdown `<picture>` blocks using `(prefers-color-scheme: dark)` and `(prefers-color-scheme: light)` media queries.
- Keep clear space equal to at least half the dot radius around the symbol mark, and never alter stroke proportions, tilt angles, or palette pairings.
- Use [favicon.svg](favicon.svg) for browser favicons and small UI avatars where 16px-32px legibility benefits from heavier stroke weights.
