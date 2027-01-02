# V7.1.1 公开轨迹与行车影像复核

**严格验收未通过。** 上轮 25 个候选地点保留。本次仍有 95 处缺少可用于游戏、能够独立定位的地面原片。没有移动核验点、改变 500 米上限、重复使用影像或替换成卫星图。本次也没有把估算位置写成相机 GPS。

| 路线 | 原有候选 | 待补 | 有邻近公路轨迹样点 | 本轮新增通过 |
| --- | ---: | ---: | ---: | ---: |
| 羌塘荒原 | 0 | 20 | 0 | 0 |
| 青藏公路 | 7 | 13 | 13 | 0 |
| 川藏公路 | 8 | 12 | 12 | 0 |
| 新藏公路 | 2 | 18 | 17 | 0 |
| 珠峰公路 | 6 | 14 | 14 | 0 |
| 神山圣湖 | 2 | 18 | 18 | 0 |

## 羌塘双湖以北

游戏原长 40 公里，核验点从 33.500509°N、88.912240°E 延伸至 33.827250°N、89.002205°E。核对了两段道路 [248458616](https://www.openstreetmap.org/way/248458616) 与 [248458624](https://www.openstreetmap.org/way/248458624)。两者均可追溯到 [2013 年的原始变更集](https://www.openstreetmap.org/changeset/19127032)，其中注明 [文布南村—双湖—班戈行车轨迹](https://www.wikiloc.com/car-trails/wen-bu-nan-cun-shuang-hu-ban-ge-5688794)。该记录给出了 45,808 个坐标点的总数，未发现可与这段路逐点核对的原片。

还查到了 [2014 年双湖县—普若岗日冰原越野轨迹](https://uk.wikiloc.com/marshruty-bezdorizhzhia/shuang-hu-xian-pu-ruo-gang-ri-bing-yuan-7453594)。页面列出 1,975 个轨迹点及配图，未能确认图片的实际机位及游戏复用授权。仅用作溯源。

[OSM 公开 GPS 窗口](https://api.openstreetmap.org/api/0.6/trackpoints?bbox=88.905369,33.493101,89.014629,33.833365&page=0) 和 Panoramax 公开检索未返回该走廊的对应素材。复查 [Mapillary](https://www.mapillary.com/app/?lat=33.672171&lng=88.952082&z=11) 和 [KartaView](https://kartaview.org/map/@33.661,88.95,12z) 的全线与分段覆盖，未看到可核验的影像序列。搜索结果仅代表此次公开检索所见。

## 轨迹和照片的关联

使用 [OSM GPX 数据](https://www.openstreetmap.org/copyright) 逐页检查 6 个路段。按地点距离 500 米、至道路 25 米采样点距离 60 米、沿路里程差 500 米筛选轨迹线索。过滤可识别的铁路记录，没有把不同来源串成一次行车。新藏公路第 17 点「山脚长弯」附近虽有数据，未通过道路与里程的交叉检查。

- 青藏线 [8 月 13 日](https://www.openstreetmap.org/user/liuxingy2017/traces/11428011) 和 [8 月 14 日](https://www.openstreetmap.org/user/liuxingy2017/traces/11436944) 的公开记录合计得到 6,200 个带时间的样点。核验页可导出两段 GPX。点位按 UTC，照片拍摄时刻按北京时间理解。
- 12 张原片有独立坐标，同一时刻插值位置到原片位置的距离约 1 至 176 米。这些照片原已在图库中。核对的是相同日期、路线、拍摄时刻和位置，不能证明录像与轨迹来自同步设备。
- 20 张原片无拍摄坐标，包括原图库 1 张与本轮新增 19 张。使用原始拍摄时刻前后夹住该时刻的两个 GPX 样点插值，记录前后 60 秒的最大位置变化。相机型号和时钟来源不同，未校准时差。只有作对照的估算里程，不参与正式覆盖。游戏选取其中 15 张，另外 5 张相近角度保留在核验页。
- 最接近的是青藏线第 18 点。观景台公路原片拍于 15:01:27，按同期轨迹推算约在 47.329 公里，离 47.344 公里核验点约 15 米。前后各 60 秒的最大位移约 20 米。该照片无独立坐标，仍待确认。

## 行车视频

以下三段均为 Liuxingy 于 2024 年 8 月 13 日拍摄，采用 Wikimedia Commons 480p 版本，截取封面，移除音轨，沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。

- [冻土路段 01](https://commons.wikimedia.org/?curid=152074251) 约 70.9 秒出现 2943 公里碑，依据游戏内 3000 公里碑位置推断此镜头在原长起点之前。
- [冻土路段 02](https://commons.wikimedia.org/?curid=152094292) 约 121.5 秒出现 2971 公里碑，约 110.9 秒已换镜头。只能用来复核路况，不能由单一里程碑倒推整段。
- [冻土路段 03](https://commons.wikimedia.org/?curid=152101114) 可见铁路、桥梁、路堤与路面。多处转场，未取得可逐帧绑定的原始 GPS 时间。

## 公开图库排查

筛查 [Flickr-Geo](https://huggingface.co/datasets/do-me/Flickr-Geo) 的 217,646,487 条坐标记录。以 505 米作初筛留出投影差异，获得 589 个不同原片编号。再按 500 米上限检查站点与道路距离、沿线里程、原有分组和街道级精度，排除 25 米内重复机位，剩 108 条线索，涉及 41 个缺口，羌塘北段无命中。索引中的 [Flickr 许可代码](https://www.flickr.com/services/api/flickr.photos.licenses.getInfo.html) 均为 0 至 3，不能据此将原片收入本游戏。逐个复查 108 条原作页，98 条有对应链接，覆盖 36 处，另外 10 条没有可核实的原作链接。23 条可见的 Creative Commons 标记仍含非商业限制，余下未发现允许本项目使用的明确授权。仅在本地地图提供外部来源页，无图像复制或授权推定。

珠峰线 [Mapillary 山口片段](https://www.mapillary.com/app/?pKey=1419331828400113) 落在已有候选的第 15 组附近，未重复计数。

## 复查方法

1. 执行 `npm run photos:routes` 和 `npm run test:field` 核对清单、时刻和地点约束。
2. 使用 Python 3.12、pyproj 执行 `python model/check-gpx-records.py --fetch --export .tools/track-review`，核实保存的公开样点和相机时刻，并生成两份 GPX。也可将 GPX_DIR 指向已保存的公开分页响应。新上传记录可能影响分页顺序。
3. 准备 FFmpeg 后执行 `npm run report:tracks -- --fetch` 和 `node model/check-track-review.mjs`。公开图像或视频发生变化会触发指纹检查。TRACK_LEADS 可选，指定本地核对过的外链 JSON 数组，每项含 route、spot、url 和 distance。未提供时不展示 Flickr 线索。
4. 验收资料和媒体仅在本地构建，公开仓库保留目录、来源、指纹、检验代码及页面。新增资料没有提高自动验收通过数。
