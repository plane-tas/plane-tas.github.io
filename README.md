# PLANE-TAS

**Planning Experiments with a Triple-Axis Spectrometer**

PLANE-TAS is a browser-based tool for planning neutron triple-axis spectrometer (TAS) experiments. It brings together accessible momentum–energy ranges, scattering geometry, instrumental resolution and its convolution with a dispersion, crystal-structure visualization, and measurement scripting.

**Web application:** https://plane-tas.github.io/  
**Source code:** https://github.com/plane-tas/plane-tas.github.io

## Features

### Q–E Range and TAS geometry

- Accessible Q–E maps for single-crystal and powder samples, within the instrument's S1/S2 limits, including negative energy transfer; the ħω range follows the monochromator/analyzer angle ranges (`M2_min`/`M2_max`, `A2_min`/`A2_max`) in the instrument files.
- Instrument files can be saved with the current settings and loaded back (Save JSON / Load JSON); a Custom instrument offers every type and crystal as a starting point.
- **Constant E map** (reciprocal-space slice in r.l.u. along the entered U and V) and **Q vector–E map** along an HKL path, sharing one clickable legend.
- Nuclear Bragg peaks (shaded by |F<sub>N</sub>|² when a CIF/mCIF is loaded) and magnetic-peak positions for one or more propagation vectors; hover labels give (h,k,l), |Q|, S1 and S2.
- Q paths selected by clicking on the Constant E map or typed as HKL points, with Snap 1/n (default 1/4, or 1/6 for lattices with 60° or 120° angles; empty = free).
- **Angle calculation & TAS geometry**: motor angles and an instrument drawing for one (h,k,l,ħω) target, with ħω, U, V and c1·U + c2·V sliders. The target is shown on the Constant E map and can be dragged there; its ħω is synchronized with the map's energy slice.
- Background powder rings, Dark-angle (sample-environment) overlays, and spurion warnings limited to higher-order combinations the instrument can deliver.
- Warnings for points outside the scattering plane or the motor limits, unreachable points, dark angles and spurions.
- The Q–E Range and Script tabs fit the visible browser height on desktop layouts.

### Resolution

- TAS resolution (Cooper–Nathans, Popovici or Eckold–Sobolev) using instrument parameters from configuration JSON files.
- Single-point and scan calculations, with projected and sliced resolution ellipses, widths and resolution matrices.
- Popovici uses component sizes in cm (distances in m), converted to second moments as in Popovici (1975) (rectangle A²/12, circle/cylinder D²/16); the source is a rectangle or circle, the detector a rectangle or cylinder, and the sample a cuboid (width, height, thickness; default 2 × 2 × 0.5 cm) or a cylinder (diameter, length), the cuboid normal or cylinder axis given by polar angles θ from Z = W and φ from X = U, and shown in a rotatable figure.
- Eckold–Sobolev (Nucl. Instrum. Methods A 752 (2014) 54) uses the same sizes, distances (including L0) and focusing, with each size as the FWHM of a Gaussian; the monochromator and analyzer orientation varies along the crystal, and the sample volume is integrated numerically (the result is represented by one 4D Gaussian). In the limit of a point sample, flat crystals and unlimited sizes it is Cooper–Nathans.
- **Absorption** (Resolution → Absorption): transmission T of the sample (shape, size and mount) with μ (absorption + incoherent) from a formula and density or the selected CIF/mCIF, as a function of wavelength; T on a U–V–W–ħω box (2D slice, three maps with sliders and log scale) or along a line (1D cut), laid out as Convolution, with an estimated time, Save CSV / Save figure and Load CSV (restores the settings and the result).
- Not available for diffractometer presets.

### Convolution

- Convolution of a dispersion table (h, k, l, energies and intensities of each branch, on a regular grid or as scattered points) with the TAS resolution (Cooper–Nathans or Popovici), under Resolution → Convolution.
- **2D slice**: three maps (ħω along U, ħω along V, and the U–V plane) over an h, k, l, ħω range, with sliders, the bare dispersion, resolution ellipses and an adjustable colour scale.
- **1D cut**: a scan between two (H, K, L, ħω) points; results can be kept for comparison.
- Integration over the resolution ellipsoid on an automatic grid (default) or by Monte Carlo sampling; an estimated calculation time is shown before calculating.
- **Absorption** (2D slice and 1D cut): the transmission of the sample from Resolution → Absorption multiplies the intensity.
- Save CSV writes the results with every calculation setting (instrument, lattice, scattering plane, ranges); Load CSV restores them. Save figure saves the 1D plot with its legend.

### Structure editor and reflections

- Load and visualize CIF and mCIF structure files. The file selected in the sidebar and in the CIF/mCIF Generator is the same. A file with several structures (multi-phase, e.g. the sample and its Al can) uses one of them: the first, or the one chosen in the file name of the CIF/mCIF Generator (a list for such a file) or under the file name in Neutron Attenuation.
- Edit the cell and the atoms in one tab (**Cell & atoms**: space group and origin choice on one line, lattice parameters on the next, then the atom table with Biso/Uij and the visibility, size and color of each site or atom), spin vectors, bonds, and polyhedral display settings.
- Separate **Crystallographic** and **Magnetic** unit-cell fields for imported mCIF structures when available. Structure's Min/Max coordinates refer to the selected unit cell.
- In the Spins editor, **Propagation vector** shows independent magnetic sites and **Manual** shows the expanded magnetic sites; nonmagnetic atoms remain in the structure.
- **Magnetic space group** above the Spins table (commensurate structures): **Identify** enters the group of the spins, and the mCIF is written with it; the empty field means P1.
- **Nuclear and magnetic Bragg reflections** as a table or graph: |F<sub>N</sub>|², |F<sub>M</sub>|², magnetic form factor, Lorentz factor, multiplicity, 2θ, Q and d. Magnetic intensities use the dipole approximation and a single magnetic domain, with the same Debye–Waller factor as the nuclear calculation; absorption, extinction and instrument corrections are not included.
- Generate, preview, download and set **CIF** and **mCIF** output.

**Magnetic-structure scope and limitations:**

- **Single-k structures only.** For the Collinear, Helical and Sinusoidal types the propagation vector must be an exact fraction with denominator at most 24 (enter `1/3`, not `0.33`).
- **Incommensurate single-k structures** of a nonmagnetic CIF use the **Incommensurate** structure type: k is used as entered and each atom of the cell is given M0, M1, M2 (components along a, b, c) and a phase, M(r) = M0 + M1 cos(2πk·r − φ) + M2 sin(2πk·r − φ); M0 is a uniform moment (e.g. conical structures). Magnetic satellites G ± k (and the M0 contribution at G) are calculated for one magnetic domain, and the mCIF is written in the superspace group P1.1'(abg)0s, or P1(abg)0 with M0 (all atoms listed, symmetry not identified).
- **Multi-k magnetic structures are not supported** for magnetic reflections or mCIF export. An incommensurate single-k mCIF can be loaded to view the structure and to calculate nuclear reflections and its magnetic satellites G ± k (from the Fourier components of the file, one magnetic domain). Additional propagation vectors in the sidebar only mark magnetic-peak positions on the Q–E maps.
- **mCIF output of a commensurate structure is written in P1** (every atom and moment) unless a magnetic space group is entered above the Spins table (by **Identify** or by hand). The name follows the definition of the BNS symbols (no serial BNS number); it is checked against the spins, and the mCIF is then written with the symmetry operations (with or without time reversal) that leave all atoms and moments unchanged and the atoms and moments not related by them.
- Moments of a loaded mCIF can be edited while keeping the magnetic symmetry given in the file. This is distinct from generating a new mCIF.
- For an imported mCIF, the parent crystallographic cell is reconstructed from explicit cell-transformation data where possible. For k = 0 without a cell transformation, the magnetic cell is the nuclear cell (P1 is used as the calculation basis when no parent space group is given). If a diagonal candidate is independently verified from atomic translations and k, it is labeled **Estimated** and nuclear peaks use the estimated structure. If a reliable parent cannot be determined, nuclear reflections are not calculated; a parent cell is **not** deduced from BNS alone.

### Script and time estimate

- Command lists (drive, driverel, scan, scanrel, scantitle, count, wait, loops) shared between the Script tab and Q–E Range → Time estimate.
- Explicit conversion between command lists and SPICE macro text.
- ASET templates for auxiliary devices (temperature, field, …) in a collapsible drawer.
- MCU-based time estimates (Calc finish / Calc MCU) and per-command warnings for motor limits, reachability, scattering plane and dark angles.

### Toolbox

- Neutron unit conversion and wavelength harmonics.
- S2 conversion between X-ray and neutron beams (from 2θ or d).
- Neutron attenuation calculations from a chemical formula and density or a CIF/mCIF (cell volume and density shown).
- Magnetic form-factor curves and data export.

## Browser data and recovery

- User-edited structure, spin and display settings are stored in the browser. Use **Reload** to discard edits and re-read the original CIF/mCIF. Keep a separate copy of important input files.
- If the application cannot recover after an interrupted rendering session, reopen the application URL with `?tas-safe-reset=1` appended (or `&tas-safe-reset=1` if the URL already contains a query). This clears the application's saved `tas-` settings and can discard unsaved edits. Then reopen the normal URL and reload the CIF/mCIF as needed.
- If that does not help, open your browser's Developer Tools → **Application/Storage** → **Local Storage** and **Session Storage** for the PLANE-TAS page, remove keys beginning with `tas-`, then reload. Do **not** clear unrelated sites' storage.

## Access statistics

The public site counts page views anonymously with [GoatCounter](https://www.goatcounter.com/) (no cookies, no personal data). Calculations run entirely in the browser; your settings and files are not sent anywhere.

## TAS geometry and sign conventions

Geometry calculations use the selected instrument configuration and the sign/geometry conventions defined in the numerical modules. **Instrument-specific configurations should be verified against the actual spectrometer before measurement.** This README deliberately does not document legacy sign-code mappings that no longer describe the intended user workflow.

## Code organization

The browser application uses plain ES modules (no build step). All code lives in `src/`; `index.html` loads `src/app.js`.

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles/*.css` | Application interface and responsive layout. Stylesheets are linked in numeric order; the order is significant. |
| `src/app.js` | Entry point: creates the feature modules and wires their dependencies; the start-up sequence (data loading, restoring saved settings, first calculation) is in `src/app/bootstrap.js` |
| `src/app/` | Shared application UI: tabs and saved settings (`ui-shell.js`), DOM/form helpers (`dom-utils.js`), data loading, fixed-beam units, sidebar rows, instrument setup, recalculation scheduling |
| `src/core/` | Reciprocal-space/TAS geometry, HKL helpers, instrument conventions, angle calculation, lattice constraints of space groups and matrix helpers |
| `src/qe/` | Q–E Range: single-crystal and powder maps, Q-vector map and path, dark-angle overlays |
| `src/geometry/` | TAS geometry view (`tas-geometry-view.js` wires the parts in `src/geometry/view/`), quick geometry targets and target sliders |
| `src/resolution/` | Resolution calculations and display (`resolution-ui.js` wires the parts in `src/resolution/ui/`) |
| `src/convolution/` | Convolution of a dispersion table with the resolution: table reading, interpolation and integration (`convolution-core.js`), and its interface (`convolution-ui.js`) |
| `src/cif/` | CIF/mCIF parsing, symmetry, nuclear structure factors and mCIF export; `cif-ui.js` installs the Structure editor parts in `src/cif/ui/` |
| `src/magnetic/` | Magnetic reflections and magnetic form factors |
| `src/toolbox/` | Unit conversion, S2 conversion, attenuation and form-factor toolbox |
| `src/script/` | Measurement scripts, SPICE and time estimates (`script-workspace.js` wires the parts in `src/script/workspace/`) |
| `tools/update_data_index.py` | Regenerates the `index.json` file lists of the data folders |

Static data stays at the project root because it is loaded by path: `instrument/`, `BG_material/`, `sample_environments/`, `neutron-data.json` and `space-groups.json`.

Each data folder (`instrument/`, `sample_environments/`, `BG_material/`) has an `index.json` that lists its files. GitHub Pages cannot list a folder, so the application reads this list; it needs no GitHub API request (which is limited to 60 per hour per IP address and would fail when many people open the site from the same network). After adding, renaming or removing a data file, regenerate the lists and commit them:

```
python tools/update_data_index.py
```

When the site is opened from a local server, the status line warns if a list does not match its folder.

## User manual

Read the **[PLANE-TAS User Manual](https://plane-tas.github.io/PLANE-TAS_Manual.html)** online, or view the [`PLANE-TAS_Manual.html`](PLANE-TAS_Manual.html) source file in this repository.

The manual includes illustrations; if an interface detail differs from the current application, follow the live application.

## Data and validation

PLANE-TAS is a planning and simulation tool. Before executing an experiment, confirm motor conventions, instrument limits, sample orientation and generated scripts on the actual instrument. Magnetic-reflection intensities are model calculations under the approximations listed above, and generated mCIF files do not identify the magnetic space group; review them before quantitative use.
