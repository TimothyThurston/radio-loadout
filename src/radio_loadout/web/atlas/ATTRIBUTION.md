# Atlas data sources and changes

These credits cover the bundled ATL-011 examples and optional online layers. The
project's COPYRIGHT and LICENSE apply to original project material. Each dataset
retains its own terms.

## Search and roads

- The local index uses the [2025 US Census Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2025.html) national [place](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_place_national.zip) and [ZCTA](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_zcta_national.zip) files.
- Driving routes and online place data use [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright). [Fix the map](https://www.openstreetmap.org/fixthemap). The three routes in drives.json were obtained on 2026-12-28 US Eastern time using the OSRM driving endpoint with full GeoJSON geometry. Only the endpoint and route fields needed by Atlas are retained. The examples are snapshots. The road network and routes can change.

## Terrain and land cover

- © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Atlas crops, aggregates and quantizes the DFW portion of the [WorldCover 10 m 2021 v200 Map](https://doi.org/10.5281/zenodo.7254221) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The modified subset is included in dfw-cover.gz.
- Zanaga, D., Van De Kerchove, R., Daems, D., De Keersmaecker, W., Brockmann, C., Kirches, G., Wevers, J., Cartus, O., Santoro, M., Fritz, S., Lesiv, M., Herold, M., Tsendbazar, N.E., Xu, P., Ramoino, F., Arino, O., 2022. ESA WorldCover 10 m 2021 v200. [doi:10.5281/zenodo.7254221](https://doi.org/10.5281/zenodo.7254221)

- Elevation data comes from [Mapzen Terrain Tiles via AWS Open Data](https://registry.opendata.aws/terrain-tiles/), courtesy of USGS. See [Terrain Tiles attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). The 100 Terrarium PNG tiles at zoom 11 span x 467–476 and y 822–831 inclusive. Heights decoded as 256R + G + B/256 − 32768 metres were rounded to whole metres. The resulting 2,560 × 2,560 pixel grid has approximately 64 m spacing around DFW. The elevation layer is independent of the visible base map.

- [ESA WorldCover 2021 v200](https://esa-worldcover.org/en/data-access) via [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/) supplies the regional land-cover samples. © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the dataset citation below. Atlas requests single-band class images with an alpha mask at 1024 × 1024 and combines neighboring 3° sheets where necessary. A 4 × 4 group of class samples represents one terrain cell. The renderer can use source overviews, so these shares approximate the source product. DFW retains its earlier 10 m source aggregation. Differences near the boundary are possible.

The Austin corridor is packaged in austin-region.gz. The source tile requests
are recorded in austin-sources.json. The terrain was decoded from Mapzen
Terrarium data and rounded to metres. The land cover was reduced to quantized
tree and built shares on the same grid.

## Offline downloads

Map services and data available from U.S. Geological Survey, National Geospatial Program.
See [The National Map terms of use](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map)
and [basemap descriptions](https://www.usgs.gov/faqs/what-are-base-map-services-or-urls-used-national-map).
Atlas stores user-selected USGSTopo, USGSShadedReliefOnly and USGSImageryOnly
tiles in the local browser. Display adjustments and overlays are applied on
the device. EOX satellite imagery is excluded from downloads. Regional
elevation and land-cover downloads use the sources and transformations
described above.

## Visible maps

- Streets uses USGS The National Map, USGSTopo, with optional dark styling. Terrain uses USGS 3DEP shaded relief with contrast enhancement and a faint topographic reference at overview scale. Aerial uses USDA and USGS The National Map orthoimagery. See https://www.usgs.gov/faqs/what-are-base-map-services-or-urls-used-national-map and https://basemap.nationalmap.gov/arcgis/rest/services . Individual bundled map tile source URLs are listed in credits.json. Images were retrieved on 2026-12-27. Publication dates vary.
- Satellite uses EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH https://eox.at (Contains modified Copernicus Sentinel data 2016 & 2017). The original mosaic is provided under CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ . Atlas adjusts display brightness and adds overlays. The app requests these images on demand. None are included in the package.

## Longley–Rice propagation

The National Telecommunications and Information Administration (NTIA)
developed [ITS ITM](https://github.com/NTIA/itm/tree/62168e686e8af4a234cf3f8067d80b543a5d52ef).
Atlas uses the point-to-point implementation from revision
`62168e686e8af4a234cf3f8067d80b543a5d52ef` and NTIA's five example profiles
and predictions. On December 29, 2026, Radio Loadout adapted the implementation
for WebAssembly, replacing Windows exports, standard-library complex
arithmetic and dynamic residual storage with a freestanding interface, fixed
buffers and equivalent rank selection. Atlas supplies browser math functions
and a two-direction interface. NTIA has not validated this adaptation.

SOFTWARE DISCLAIMER / RELEASE

This software was developed by employees of the National Telecommunications and Information Administration (NTIA), an agency of the Federal Government and is provided to you as a public service.  Pursuant to Title 17 United States Code Section 105, works of NTIA employees are not subject to copyright protection within the United States.

The software is provided by NTIA “AS IS.”  NTIA MAKES NO WARRANTY OF ANY KIND, EXPRESS, IMPLIED OR STATUTORY, INCLUDING, WITHOUT LIMITATION, THE IMPLIED WARRANTY OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, NON-INFRINGEMENT AND DATA ACCURACY. NTIA does not warrant or make any representations regarding the use of the software or the results thereof, including but not limited to the correctness, accuracy, reliability or usefulness of the software.

To the extent that NTIA holds rights in countries other than the United States, you are hereby granted the non-exclusive irrevocable and unconditional right to print, publish, prepare derivative works and distribute the NTIA software, in any medium, or authorize others to do so on your behalf, on a royalty-free basis throughout the World.

You may improve, modify, and create derivative works of the software or any portion of the software, and you may copy and distribute such modifications or works. Modified works should carry a notice stating that you changed the software and should note the date and nature of any such change.

You are solely responsible for determining the appropriateness of using and distributing the software and you assume all risks associated with its use, including but not limited to the risks and costs of program errors, compliance with applicable laws, damage to or loss of data, programs or equipment, and the unavailability or interruption of operation. This software is not intended to be used in any situation where a failure could cause risk of injury or damage to property.

Please provide appropriate acknowledgments of NTIA’s creation of the software in any copies or derivative works of this software.

## Satellite passes

Atlas includes the unmodified UMD distribution `dist/satellite.min.js` from
[satellite.js 6.0.1](https://www.npmjs.com/package/satellite.js/v/6.0.1).
The orbit of ATLAS-1 is fictional. The SGP4 test uses case 00005 from
[Vallado et al., Revisiting Spacetrack Report #3](https://celestrak.org/publications/AIAA/2006-6753/).
The test compares station geometry and times with calculations made using
Skyfield 1.55 on the same synthetic elements.

```
MIT License

Copyright (C) 2013 Shashwat Kandadai, UCSC Jack Baskin School of Engineering

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The world coastline is [Natural Earth](https://www.naturalearthdata.com/)
1:110m land, version 4.1.0 from [world-atlas 2.0.2](https://www.npmjs.com/package/world-atlas/v/2.0.2).
To make `world-land.gz`, Atlas decoded `land-110m.json` with
`topojson-client` 3.1.0, flattened the land polygons to coordinate rings,
rounded to three decimal places and gzipped the JSON. The land dataset is
for geographic context only.

```
Copyright 2013-2019 Michael Bostock

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

## HF propagation

Atlas uses a derived numerical pack from
[PyIRI 0.1.7](https://pypi.org/project/PyIRI/0.1.7/) by Victoriya Forsythe
and contributors. It contains the 12 monthly CCIR foF2 and M(3000)F2
coefficient sets and a sampled [IGRF-13](https://doi.org/10.1186/s40623-020-01288-x)
magnetic field for 2025.0 at 300 km. Atlas stores inclination in hundredths
of a degree and total intensity in units of 4 nT on a two-degree grid.
The compiler is `scripts/build_hf_pack.py`. PyIRI supplies the original
data, the regeneration functions and the numerical reference for tests.
The browser implements the expansions and its own multi-hop approximation.

- [PyIRI model and software](https://github.com/victoriyaforsythe/PyIRI)
- [ITU-R P.533-14](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.533-14-201908-I!!PDF-E.pdf), sections 3.4–3.5, F2 characteristics and basic MUF
- [ITU-R P.1239-1](https://www.itu.int/dms_pubrec/itu-r/rec/p/R-REC-P.1239-1-200702-S!!PDF-E.pdf), section 4, foE
- [US Naval Observatory approximate solar coordinates](https://aa.usno.navy.mil/faq/sun_approx)

PyIRI license

```
MIT License

Copyright (c) 2023 victoriyaforsythe

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
