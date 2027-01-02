# 基础版素材清单

## 北向地图

- 坐标和路网见 [data/atlas.json](data/atlas.json)。路网从 [Geofabrik 西藏](https://download.geofabrik.de/asia/china/tibet.html) 与 [青海](https://download.geofabrik.de/asia/china/qinghai.html) 的 2026-12-31 OpenStreetMap 快照裁切、简化。© OpenStreetMap 贡献者，衍生数据库遵循 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。各项的 `ways` 数组给出所取道路 ID 和行驶方向。地图点以 1800 × 1440 的左上为原点，`bounds` 给出西、南、东、北经纬度，`trace` 最后一维为该实地路段的累计米数。
- `assets/north-*.webp` 取自 [ESA WorldCover Sentinel-2 RGBNIR 年度合成](https://registry.opendata.aws/esa-worldcover-vito-composites/)，包含由 ESA WorldCover consortium 处理的 2020、2021 年 Copernicus Sentinel 数据，遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。使用裁切、局部投影、对比度调整和道路叠加。两期均缺测的位置用下述 GLO-90 地形晕渲补充。[完整署名](data/atlas-sources.txt)。
- 构建日常游戏不需要联网或 Python。若要复现地图，设置 `NORTH` 为缓存目录，放入快照 `tibet.osm.pbf` 和 `qinghai.osm.pbf`。Python 需要 osmium、shapely、pyproj、numpy、scipy、Pillow、tifffile 和 imagecodecs。先运行 `python model/map-extract.py`，再运行 `python model/map-build.py --fetch --bake --refresh`。缓存目录输出的 `atlas.json` 与 `north-*.webp` 分别放入 data 与 assets，核准后更新 free-assets.json 的 SHA-256。

## V5.0 精华路段与高清版

- `assets/ridge-*.bin`、`data/highlights.json` 的起伏数据来自 [Copernicus DEM GLO-90](https://registry.opendata.aws/copernicus-dem/)。由 `model/bake-v5.py` 在各区域局部坐标系取样，按 100 m 网格保存，使用新设计的虚拟道路中心线与坡度曲线。可在 V3 Python 环境运行脚本，使用 `CHANGTHANG_CACHE` 指定下载缓存。
  produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- 风景及事件参考 [西藏文旅厅的普若岗日介绍](https://wlt.xizang.gov.cn/xwzx_69/wlyw/wldt/202406/t20240627_423024.html)、[国家林草局的五道梁迁徙记录](https://www.forestry.gov.cn/lyj/1/kpzrbhd/20260604/673801.html)、[林芝市 G318 沿线介绍](https://www.linzhi.gov.cn/linzhi/zmlz/201812/bc6ff62e851d4e97bd808c157857485c.shtml)、[鲁朗林海](https://www.eco.gov.cn/news_info/40503.html)、[西藏交通运输厅新藏公路简介](https://jtt.xizang.gov.cn/xxgk/fdzdgknr/jggk/jtgk/201611/t20161130_233600.html)、[当雄县纳木错简介](https://www.dxx.gov.cn/dxxrmzf/jdjs/202312/17d9f1fcc5c944aaa245f2b0836fcad7.shtml)。未打包这些网页的图片和文章。
- `hd/` 的六张 4K 颜色贴图来自 Poly Haven 的 [Asphalt 04](https://polyhaven.com/a/asphalt_04)、[Dry Ground Rocks](https://polyhaven.com/a/dry_ground_rocks)、[Rocky Trail](https://polyhaven.com/a/rocky_trail)、[Cliff Side](https://polyhaven.com/a/cliff_side)、[Brown Mud Rocks 01](https://polyhaven.com/a/brown_mud_rocks_01)、[Snow 01](https://polyhaven.com/a/snow_01)，按 [CC0](https://polyhaven.com/license) 使用。Basis Universal 1.16.3 转码参数为 `-ktx2 -mipmap -q 142`。法线贴图沿用原有资源。高清版的 `nature.meshopt` 是 `assets/nature.bin` 经 Meshopt 1.3.0 按 4 字节步长无损压缩后的数据，前四字节记录小端原长度。转码器和解码器许可见 [NOTICE](hd/NOTICE.txt)。
- `assets/motor.wav` 来自本项目用 Sound 生成的原创发动机效果音，由 `model/engine-loops.py` 去除低频偏移、归一化并制作循环。转速和负载在 Web Audio 中驱动播放速度及混合比例。没有收录厂商实车录音。
- `full-local/` 和本地车模 HTML 含私人车模，保持在本机。仓库不收录 3D66 模型及本地 MP3。

## V3.0 数据与自然素材

- `data/roads.json` 中的道路来源为 [© OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，道路数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。纳木错取自 [283610195](https://www.openstreetmap.org/way/283610195)，G109 反向取自 [35476714](https://www.openstreetmap.org/way/35476714)，然乌湖谷取自 [1391415322](https://www.openstreetmap.org/way/1391415322) 与 [61509345](https://www.openstreetmap.org/way/61509345)。保留每 100 米的原始方向参考点和约每 40 米的改编道路节点。
- `assets/relief.bin` 与道路高程衍生自 [Copernicus DEM GLO-90](https://registry.opendata.aws/copernicus-dem/)，请保留[官方要求的署名](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM)。

  produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
- 地表亮度使用 [NASA EOSDIS GIBS](https://nasa-gibs.github.io/gibs-api-docs/) 的 Terra MODIS Corrected Reflectance True Color 多日期低分位统计，缺少覆盖时回到中性值。游戏只携带亮度、地形与曲率，不下载在线地图。
- `assets/nature.bin` 由 Poly Haven 的 [Boulder 01](https://polyhaven.com/a/boulder_01) 与 [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) 简化并烘焙顶点颜色。`assets/asphalt.jpg` 使用 [Asphalt 04](https://polyhaven.com/a/asphalt_04) 的 1K 漫反射贴图。三者采用 [CC0](https://polyhaven.com/license)。

### 重建数据

游戏直接读取仓库中已生成的三个文件和贴图。重建时在单独的缓存目录运行 `python ../../model/bake-v3.py`，依赖见脚本开头。Overpass 返回的含 geometry 的道路 JSON 依次命名为 lake、pass、ice。GLO-90 原始 GeoTIFF 使用 N30E090、N30E091、N32E091、N32E092、N33E091、N33E092、N29E096，依次为 30、30e、32、32e、33、33e、29。GIBS 的 512 × 512 一度方格图片以纬度数字开头，日期为 2023-10-02、10-15、10-25、11-10 和 2024-09-10、10-13、10-18。Poly Haven 的 1K glTF 放入对应素材 ID 的目录，沥青贴图命名为 asphalt.jpg。三块山体数据按地图顺序保存，每块 401 × 441 点，每点包括小端 16 位高程、8 位亮度和 8 位起伏明暗。

## 原有基础素材

驾驶音乐 `lake-light.mp3`、`high-pass.mp3`、`night-rain.mp3` 由 Sound 为本项目生成，经过响度调整、淡入淡出和 MP3 编码。第三首在中段剪去静音并交叉淡化。游戏不请求外部电台。原始 WAV 和生成时的工作文件不打包。

| 文件 | 作者和来源 | 许可 | 商用 / 再分发 |
| --- | --- | --- | --- |
| sky.webp（雪山） | W. Mason Fuller，[Everestpanoram.jpg](https://commons.wikimedia.org/wiki/File:Everestpanoram.jpg#Licensing) | 作者释放至公有领域，详见原页 | 可以 / 可以 |
| sky.webp（环境与云） | Poly Haven，[Kloppenheim 06](https://polyhaven.com/a/kloppenheim_06)、[Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy) | CC0 | 可以 / 可以 |
| ground_diff.jpg、ground_nor.jpg | Poly Haven，[Dry Ground Rocks](https://polyhaven.com/a/dry_ground_rocks) | CC0 | 可以 / 可以 |
| gravel.jpg、gravel_nor.jpg | Poly Haven，[Rocky Trail](https://polyhaven.com/a/rocky_trail) | CC0 | 可以 / 可以 |
| sand_diff.jpg | Poly Haven，[Gravelly Sand](https://polyhaven.com/a/gravelly_sand) | CC0 | 可以 / 可以 |
| rock_diff.jpg、rock_nor.jpg | Poly Haven，[Cliff Side](https://polyhaven.com/a/cliff_side) | CC0 | 可以 / 可以 |
| scree_diff.jpg | Poly Haven，[Brown Mud Rocks 01](https://polyhaven.com/a/brown_mud_rocks_01) | CC0 | 可以 / 可以 |
| tank-parts.glb | [本项目的车身和内饰部件源码](model/tank-parts.mjs) | ISC | 可以 / 可以 |

在项目根目录执行 `node model/tank-parts.mjs` 可重建 GLB 并打印校验值。网格与 `vehicle.js` 共用以米为单位的车辆局部坐标，车头朝向 −Z。Grip 和 Airbag 使用方向盘局部坐标。GLB 保留顶点色、局部阴影和 UV，游戏载入时按材质合批，并为皮革添加微小凹凸。参考照片未打包。

[Poly Haven 的许可](https://polyhaven.com/license)针对素材文件，不包括网站截图、预览渲染、标志等。贴图经过压缩或合成；本项目对上述处理的自有部分允许随基础版按 ISC 使用。`preview.jpg` 为游戏截图。基础版车辆、地形、经幡和音效由源码生成。

运行时依赖 Three.js 使用 MIT 许可，须保留版权及许可声明。构建脚本将其和本项目声明写入 HTML，二次分发时请保留。

更新素材须先核对商业使用、修改、网页交付和源文件再分发权限，记录来源并更新 `free-assets.json` 的 SHA-256。仅允许成品使用的素材不能提交到这里。

## 出发页预览

`assets/cover-*.webp` 为项目基础版 Three.js 场景直接渲染的静帧和小尺寸预览。车辆使用基础版坦克 300 或经典探险车，未使用本机 3D66 车模及其贴图。预览沿用本页所列场景、天空、材质和地理资料的来源与许可。

## V6.0 路线与地形资料

- `data/expeditions.json` 含源道路编号、图册范围、参考轨迹、里程对照及驾驶中心线。道路、铁路、水体与地点 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，摘录来源为 Geofabrik Tibet / Qinghai，与 data/atlas-sources.txt 相同。OSM 衍生数据库按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。
- `assets/survey-*.bin` 含 641 × 641 个按 200 米间距重采样的远景高程点、精华及原长的局部高度场。水体参考 OSM，标高为 [Copernicus DEM GLO-90](https://registry.opendata.aws/copernicus-dem/) 衍生地表值。Produced using Copernicus WorldDEM-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- `assets/expedition-*.webp` 北向卫星图使用 ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2020, 2021) processed by ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。影像经过裁切、重采样、调色和对比度调整，缺测处以高程晕渲补充。[公开数据](https://registry.opendata.aws/esa-worldcover-vito-composites/)。
- 使用 Python 3.12、numpy、scipy、tifffile、imagecodecs、pyproj、shapely、Pillow 复现。先按旧版步骤在 NORTH 准备两地的 OSM jsonl。CHANGTHANG_CACHE 指向 GLO-90 GeoTIFF 瓦片目录，SURVEY_EXTRA 可提供缺少的外围瓦片，本次包含 N27E086、N27E087、N34E088、N34E089、N30E080、N31E080、N36E093 和 N32E079。运行 `python model/bake-v6.py` 后运行 `python model/expedition-atlas.py`。后者按需读取 Sentinel-2 的公开 COG 瓦片。这两步更新衍生数据及 free-assets.json。日常运行直接使用已提交的离线数据。
- V6.0 的公用数据不包含本地 3D66 车模和私人音乐。对外分发前需独立核对车模、品牌、音频和地理资料的授权范围。

## 纳木错东岸 · V6.3

- 地理参考路、纳木错水体、半岛支路与设施位置来自项目已有 Geofabrik Tibet 快照，© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，路网数据库采用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。当亚线末端 [27167596](https://www.openstreetmap.org/way/27167596) 接 [304892235](https://www.openstreetmap.org/way/304892235) 与 [304892976](https://www.openstreetmap.org/way/304892976)。接驳站、寺院与建筑轮廓参考节点 12879448688、298097214、建筑 414226328。只作为模拟场景，部分道路有通行限制。
- 地表高程使用 [Copernicus DSM GLO-30](https://registry.opendata.aws/copernicus-dem/) 中 N30E090、N30E091、N31E090、N31E091 四幅 1° 瓦片。Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved. 30 米为名义采样间距，模型不能解析每条车道或每块岩石。地表字段使用 [ESA WorldCover Sentinel-2 RGBNIR 年度合成](https://esa-worldcover.org/en/data-access) 的红与近红外通道估算植被，含 2020、2021 年 Copernicus Sentinel 数据，ESA WorldCover consortium 处理，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
- 30 张照片的标题、原作者、许可、原作页、预览地址和指纹逐张列于 [实拍来源表](data/namco-photos.json)。照片独立适用各自的 CC BY、CC BY-SA 或 CC0 条款。预览图按 Wikimedia Commons 返回的字节保存。程序对照使用历史照片，并非实时街景。原图与用户图库未上传。
- 碑石正面使用[白云悠悠拍摄的那根拉山口](https://commons.wikimedia.org/wiki/File:那根拉山口_lakenla_-_panoramio.jpg)（[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)）。预览图通过贴图坐标映射到独立建模的碑面，该映射碑面亦按 CC BY-SA 3.0 提供。未准备图片时用自绘题刻。弯道镜参考 Chen Zhi 的 56977910，路面参考 Ivan Chen 的 61701477，接驳车参考 Chen Zhi 的 56977918，寺院立面参考钉钉的 83335830。三维建筑、车辆与道路标线为模拟制作，具体桩位、车位、纹理、机位和视场角含估算。
- 重新烘焙需 Python 3.12、numpy、scipy、shapely 2.1+、pyproj、osmium、tifffile 与 imagecodecs。设置 `NORTH` 为原始地图缓存，包括 tibet.osm.pbf、tibet.jsonl 和 map-build.py 的 10 米 RGBNIR 缓存。设置 `NAMCO_DEM` 为 GLO-30 瓦片目录，在仓库执行 `python model/bake-namco.py`。脚本沿用现有平面轨迹和里程，生成 200 米远景采样、精华/原长各 24/30 米近场采样、植被指数和有符号岸距。输入数据精度与游戏网格间距不同。

## V7.0 地表与取景

- 七条实景线路的 `assets/surface-*.bin` 来自 [ESA WorldCover 年度合成](https://esa-worldcover.org/en/data-access) 和项目已有 Copernicus 高程。ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2020, 2021) processed by ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。按原长与精华布局分别重投影，提取地表亮度、红光与近红外植被指数、红蓝色差和地形凹陷量。文件每格占 16 位，四项分别占 5、5、3、3 位。零值区域使用中性色。地表采样间距和高程采样间距各自独立。
- 先依照 V6.0、V6.3 的步骤准备 `NORTH` 下的年度合成缓存、高程和路网。使用 `python model/bake-namco.py` 重新生成东岸数据后运行 `python model/bake-surfaces.py`，最后运行 `node model/check-surfaces.mjs` 验证各字段。原长及精华数据按 `data/expeditions.json` 中的布局顺序拼接，游戏按所选模式读取。加载公开网页时仅请求所选线路的地表文件。
- [实拍来源表](data/namco-photos.json) 扩至 102 张，包含 101 条来源坐标。位置为作者或来源平台提供的坐标，可能与照片主体、标题或真实机位不一致。44 张距参考线约 500 米以内且未发现明显位置冲突。31 张区域资料单列，其中两张因碑体位置冲突仅作外观参考。未提供坐标的寺院立面以建筑轮廓辅助取景。没有用游戏方位覆盖原作信息。
- 山口碑正面继续使用白云悠悠的 CC BY-SA 3.0 作品。黑帐篷结构参考 [McKay Savage 摄影](https://commons.wikimedia.org/?curid=23470682)，浅滩色调和波纹参考 [Chen Zhi 摄影](https://commons.wikimedia.org/?curid=56977696)，岩壁与寺前低墙参考[寺院南立面](https://commons.wikimedia.org/?curid=83335830)。营地及游客车辆的具体位置按游戏场景布置。
- 对照页及用户构建内保留预览图的独立署名、许可和原作链接。Git 仅包括照片资料、获取脚本及校验值。分发前请检查代码、地理数据、预览图、音乐、车型和品牌等各自的许可范围。
- 从已核验的 Commons 原图读取 63 份相机时间、33 份高程和 26 份磁北朝向。原片时间未校时，和来源页标注不同的日期并列保留。遵循 [CIPA Exif GPSImgDirectionRef](https://www.cipa.jp/std/documents/e/DC-X008-Translation-2019-E.pdf#page=81)，以 [IGRF-14](https://www.ncei.noaa.gov/products/international-geomagnetic-reference-field) 计算照片时空位置的[磁偏角](https://www.ncei.noaa.gov/products/magnetic-declination)。25 张照片有可用的朝向及近线坐标，其余资料只提供外观参考。相机位置以游戏里程点为锚，使用局部东、北偏移，离地高度设为 1.62 米，俯仰根据构图估算，未把相机的 GPS 高程直接写入地形。
- 元数据可用 `python model/read-photo-poses.py` 从已下载的 Commons 原图复核。安装 Pillow、pyproj 和 ppigrf 2.2.0，设置 `NAMCO_ORIGINALS` 指向按页面编号存储的原图目录。脚本只读已有的 `编号.jpg`，用来源平台提供的原图指纹确认版本。日常游戏及预览图下载不需要 Python。

## V7.1.1 实景路线数据

- 除 X105 外的六条路线按原有 [OpenStreetMap](https://www.openstreetmap.org/copyright) 参考道路线重新读取 Geofabrik 提取数据，核对行驶方向、裁切、25 米弧长采样和桥隧区间。道路数据库及衍生路网 [data/expeditions.json](data/expeditions.json) 按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。中心线误差检查仅验证相对于项目路网快照的重采样一致性。日土历史牌楼附近的支街方向参考 [OSM 307723574](https://www.openstreetmap.org/way/307723574)，该地标不跨越 G219 主路。
- 高程来自 [Copernicus DEM GLO-30](https://registry.opendata.aws/copernicus-dem/)，六条线路使用 32 幅一度网格。Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved. 公路每 25 米采样，两个布局的近景格距均为 30 米。远景源数据按 200 米重采样，部分外围几何每隔一个格点取样，指定山峰的局部加密层为 50 米。高程是地表模型，未复测树冠下的路面或隧道内部。每个水体分别采样内部高程的中位数，游戏里根据两种里程布局的垂直基准调整。无可靠水深资料，水下坡度为模拟。
- 120 个固定地点见 [data/range-stations.json](data/range-stations.json)。北向对照来自 [ESA WorldCover 年度影像](https://esa-worldcover.org/en/data-access)，使用 2021 年 Sentinel-2 RGBNIR 合成，缺测处由 2020 年补齐。ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2020, 2021) processed by ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。每个位置独立重投影到同一局部坐标系，以 10 米格距输出 192 × 192 格，固定色调映射后以 RGB565 储存。卫星图无法确认车道标线、桥下路况和当日通行条件。
- 六条线路合计 523 张 Wikimedia Commons 图片和 6 张 iNaturalist 图片。新增的 [TonyT 鲁朗观测](https://www.inaturalist.org/observations/131158921) 含两张照片，均为 CC BY 4.0。其中一张用于路景对照。James Eaton 和 observe-syz 的四张生态照片为 CC0。逐图原作链接、作者、许可证、指纹和可用的拍摄信息在 [data/range-photos.json](data/range-photos.json)。按原作独立许可，不将区域照片或卫星图计作沿线地面实拍。中英文标题只是检索线索，照片坐标可能来自设备、作者或平台标注。没有实测朝向的画面采用构图估算。
- 索南达杰保护站碑面裁切映射自 [Liuxingy 的原作](https://commons.wikimedia.org/?curid=152958641)，改编碑面沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。色季拉碑面取自 [ping lin 的原作](https://commons.wikimedia.org/?curid=59619785)，改编碑面沿用 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)。日土牌楼匾额及立柱字样裁自 [Eric Feng](https://commons.wikimedia.org/?curid=85457514)，裁切部分沿用 [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/)。检票点的标牌裁自 [guan](https://commons.wikimedia.org/?curid=54469968)，沿用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。建筑和周边环境独立建模。霍尔白塔参考 [Nicolai Bangsgaard](https://commons.wikimedia.org/?curid=144956615)，G109 里程碑参考 [Liuxingy](https://commons.wikimedia.org/?curid=152533828)。
- [取景参数](data/landmark-frames.json) 中 size 为原片预览宽高，camera 按顺序记录模型局部眼点 x、y、z、目标 x、目标 y 和垂直视角，目标 z 固定为 0。marks、checks 每行均为原片像素 x、y 及模型局部三维坐标。仅 marks 用于拟合。取景参数适用于历史照片对照，不是测绘成果。
- 重建时按上述步骤准备 NORTH 路网与 WorldCover 缓存。设置 DEM71 为 GLO-30 缓存目录、FIELD71 为临时工作目录。依次运行 `python model/fetch-glo30.py`、`python model/bake-71.py`、`python model/bake-control.py --fetch`、`python model/bake-surfaces.py`、`node model/check-surfaces.mjs`。更换输入后请使用空的临时工作目录，不要用 RESUME 继承旧数据。游戏读取已提交的数据，无须 Python 或联网。V7.1 的新网格使用 zlib 无损压缩，浏览器需支持 DecompressionStream。

### V7.1.1 实拍定位复算

- 安装 Python 3.12、pyproj、NumPy、SciPy、tifffile。校验站点使用 `python model/register-photos.py`。增加坐标资料后可用 `--output 文件名` 导出复核用副本。脚本只处理有坐标的近线照片，原图、作者和许可不变。区域素材需先人工核对拍摄地点、主体和使用条件。
- 按每条线路的局部方位等距投影，将照片坐标投到最近的路网线段，用段序号和段内位置计算原长里程，并在同一段内插值精华里程。发卡弯上采样点的直线距离短于原始弧长，不能将折线累积长度直接当作里程。游戏验收还会用独立的北向地图坐标反查位置。
- `python model/fit-landmarks.py` 仅根据 marks 重算取景参数，再用另行标注的 checks 检查结果。启用 `--hor` 需在 DEM71 下准备 GLO-30 的 N30 E081 瓦片。脚本将霍尔历史照片的 29 个山脊像素与 0.1° 方位间隔的高程轮廓比较。按水平相机近似，在六种视场中 21° 的最低均方根误差约 1.01°，对应方位约 67.4°。这是基于山形的方向推断，缺少实测方位，积雪、建筑及视线可能存在较大差异。

### 公开轨迹与行车视频

[独立核验索引](data/route-tracks.json) 的公开 GPS 样点与照片轨迹参照均来自 [OpenStreetMap](https://www.openstreetmap.org/copyright) 贡献者，衍生的轨迹数据按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。每条附有具体来源。仅保存用于核验的点。时间按 UTC，照片按北京时间。没有把插值坐标写入原片元数据。

独立核验页选用 Liuxingy 的 32 张照片与 3 段视频。视频和由其截取的封面均按照原作 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供，使用 Wikimedia Commons 的 480p 转码，去除音轨，保留画面。每张照片及每段视频的原作、署名、许可与文件指纹保留在目录中。视频只供路况复核，未装入默认游戏资源。游戏中的 14 张新增照片按各自原作许可提供。

查找候选素材时另检索了 [do-me/Flickr-Geo](https://huggingface.co/datasets/do-me/Flickr-Geo) 元数据，来源为 hlky 的 [Flickr](https://huggingface.co/datasets/bigdata-pw/Flickr)，数据库按 [ODC-By 1.0](https://opendatacommons.org/licenses/by/1-0/) 提供。检索只作线索筛选，未将该库的图片或原始数据放入游戏。

### V7.1.2 路侧地物与取景

- [沿线地物](data/corridor.json) 从本项目相同的 Geofabrik 西藏与青海 OpenStreetMap 快照提取。© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。使用前述 NORTH 缓存，安装 pyosmium（Python 包 osmium）、NumPy、pyproj、SciPy 和 Shapely 2 后执行 `python model/bake-corridor.py`。保留原始要素编号，米制坐标为局部方位等距投影的向东和向南距离。站点编号使用路网采样的原始里程。
- buildings 为建筑轮廓的最小外接旋转矩形。lines 只连接有塔位标注的电力线节点，rail 为青藏铁路折线，sites 为观景点和铁路站节点。rivers 为河流中心线与已记录公路桥的交点。两种里程按同一站号映射，压缩后不满足场地或通行条件的建筑会被剔除。观景台的具体摆放会避开平滑后的车道、邻近回头弯和原有山口碑。
- 建筑的楼高、风格、窗户、栏杆、天线、桥墩、电力线弧垂、路侧护栏与栅栏均为游戏模型。河床深度、水位、坡形和宽度为局部估算。未根据照片新造未知经纬度的铁桥或里程碑。雪天薄冰只改变浅水视觉，不改变涉水限制。
- [取景与游记链接](data/field-views.json) 指向 8264 作者公开游记。仅凭指示牌、图注和地貌相似性不确认同机位，也未将这些网页配图复制为材质或内置图片。原有铭牌裁切和图册许可仍见上文。
- [六线高程烘焙](model/bake-71.py) 统一投影北向坐标与 WebGL 南向坐标的符号。命名点附近 1,450 米范围内取 50 米格网的最高样点供取景。该高度有格网误差，不代表山峰公布的真实海拔。复测从实际二进制网格重新取最大值，验证镜头使用的每一处样点。

### V7.1.3 七条线路逐段校准

[里程参数](field-profile.js) 使用原长米数。105 个控制点之间平滑插值，表中的值是相对美术和物理参数。现有高程和地表影像仍决定大尺度地形及水陆边界。细部侵蚀、路肩排水、补缝和碎石分布属于模拟，未通过网页照片反推测量值。

[新增地标](photo-sites.js) 的九个参考节点来自前述 Geofabrik 青海与西藏提取，© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。使用与道路相同的局部投影和 25 米里程样点，精华线仅随路段平移。地名点、停车区、观光设施的标注不能证实具体建筑的形状、朝向和用途。五道梁与纳木湖镇取地点标注。云加村按村落节点布置，路边的方向牌为游戏引导，田块和建筑并无逐栋测绘。未确认的羌塘保护站和监测点没有纳入。

[参考索引](photo-notes.js) 只保存自驾主题、作者、8264 论坛页码和楼层片段等线索。来源组首图为楼内配图次序，组内照片数量仅表示本地观察的样本量。地形、护栏和地标均由程序绘制。网页实拍、私人图册和对照页不进入发行包或源码库，原有开放许可的实拍按各自清单署名。未新增游记图片的游戏使用许可。
