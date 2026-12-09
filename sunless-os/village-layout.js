/* Authored world coordinates. X/Y are ground position; Z is local elevation.
   A single orthographic projection is shared by artwork, routes and cutaways. */
(() => {
 'use strict';
 const district=(id,color,label,roof,home,stations)=>({id,color,label,roof,home,stations});
 window.SunlessVillageLayout=Object.freeze({width:1672,height:941,asset:'assets/village/village-v1.png',
  districts:[
   district(0,'#e3c579',[805,535],{x:685,y:78,w:238,h:217,shape:'star'},[996,453],[['Realm table',803,370],['Intent altar',698,451],['Dispatch gate',904,459]]),
   district(1,'#bfd6a1',[302,435],{x:49,y:24,w:212,h:266,shape:'castle'},[460,363],[['Drafting table',380,182],['Creation bench',309,310],['Review dais',452,311]]),
   district(2,'#9ccadf',[1366,416],{x:1356,y:20,w:239,h:212,shape:'observatory'},[1494,347],[['Star chart',1268,292],['Discovery lens',1313,181],['Survey platform',1433,290]]),
   district(3,'#bad4a1',[1383,882],{x:1226,y:493,w:212,h:137,shape:'library'},[1532,794],[['Memory shelves',1496,733],['Archive desk',1219,723],['Context well',1351,705]]),
   district(4,'#efb779',[294,882],{x:86,y:485,w:244,h:231,shape:'forge'},[452,802],[['Assembly bench',294,738],['Testing furnace',402,623],['Tool rack',432,732]]),
   district(5,'#c8afe0',[805,916],{x:732,y:531,w:151,h:155,shape:'council'},[1020,833],[['Strategy table',809,763],['Reflection pool',668,759],['Planning stones',959,766]])
  ],
  // Connected junctions on the visible lanes. Buildings and workstation props
  // are solid ground obstacles; no route is allowed to pass through a roof.
  nodes:[['west',31,453],['nw',560,396],['north',605,145],['northSquare',805,64],['ne',1024,159],['eastSquare',1050,440],['east',1434,448],['cross',807,542],['sw',552,574],['southWest',535,849],['south',808,934],['southEast',1115,834],['se',1116,581]].map(([id,x,y])=>({id,x,y,z:0})),
  edges:[['west','nw'],['nw','north'],['north','northSquare'],['northSquare','ne'],['ne','eastSquare'],['eastSquare','east'],['eastSquare','cross'],['cross','sw'],['sw','nw'],['sw','southWest'],['southWest','south'],['south','southEast'],['southEast','se'],['se','eastSquare']],
  bounds:{minX:20,minY:20,maxX:1652,maxY:921}
 });
})();
