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
