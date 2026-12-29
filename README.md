# 潮汐手记 · Tidebound Atlas

一座虚构江南河口的测潮、绘图、船只操纵与航路验证模拟。用亲手观察的水深和流向预测可以通航的水道，绘制个人航图，再用实际船只验证。水深、桥下净空、流速、吃水影响航行，真实测绘成果持续留在手记中。

## 开发
```sh
npm ci
npm run dev
npm run build
npm test
```

浏览器内离线模拟，Three.js/TypeScript/Vite；场景、船只和水流原创程序化构建。潮况及地理为简化虚构模型，不可用于现实航海。 

## 资源与参考
- [NOAA 潮汐与水流](https://oceanservice.noaa.gov/facts/moon-tide.html) 科学背景。
- [大都会《乾隆南巡图·黄淮交流》](https://www.metmuseum.org/art/collection/search/49251)（Public Domain）历史建筑参考，非历史复原。
- [Three.js](https://github.com/mrdoob/three.js)（MIT）。
