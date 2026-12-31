# 基础版素材清单

`assets/` 收录以下九份贴图、一份自制三维模型和三首驾驶配乐。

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
