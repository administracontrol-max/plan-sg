'use strict';
// Tabla de alimentos para calcular calorías sin IA. Valores aproximados por 100 g (o 100 ml).
// [nombre, palabras clave (separadas por |), kcal, proteína, hidratos, grasa, ración en g, nombre de la ración, emoji]
window.FOODS=[
['Cerveza','cerveza|caña|birra|quinto|doble',43,0.5,3.5,0,200,'caña (200 ml)','🍺'],
['Tercio de cerveza','tercio|tercio de cerveza|tercios de cerveza|tercios|botellin|botellín|lata de cerveza',43,0.5,3.5,0,333,'tercio (333 ml)','🍺'],
['Jarra de cerveza','jarra|pinta|jarra de cerveza|jarras de cerveza|pinta de cerveza',43,0.5,3.5,0,500,'jarra (500 ml)','🍺'],
['Cerveza sin alcohol','cerveza sin|sin alcohol|0,0|00',25,0.3,5,0,330,'botellín (330 ml)','🍺'],
['Vino tinto','vino|tinto|blanco|rosado|copa de vino',85,0,2.6,0,150,'copa (150 ml)','🍷'],
['Cava','cava|champan|champán|espumoso',80,0,1.5,0,120,'copa (120 ml)','🥂'],
['Combinado','cubata|copa|combinado|gin|ginebra|ron|whisky|vodka|tonic',85,0,9,0,250,'copa (250 ml)','🍸'],
['Vermut','vermut|vermú|vermouth',140,0,15,0,100,'vaso','🍷'],
['Refresco','refresco|coca|cola|fanta|sprite|aquarius|nestea|zumo',42,0,10.5,0,330,'lata (330 ml)','🥤'],
['Refresco zero','zero|coca cola zero|cola zero|coca zero|light|sin azucar|sin azúcar|diet',1,0,0,0,330,'lata (330 ml)','🥤'],
['Zumo de naranja','zumo de naranja|zumo natural',45,0.7,10,0.2,200,'vaso (200 ml)','🧃'],
['Café con leche','cafe con leche|café con leche|cortado|capuchino|latte',30,2,3,1.2,200,'taza','☕'],
['Café solo','cafe solo|café solo|espresso|expreso|cafe|café',2,0.1,0,0,30,'taza','☕'],
['Colacao','colacao|cola cao|nesquik|chocolate caliente',75,3.5,10,2,250,'taza','☕'],
['Leche entera','leche entera',65,3.1,4.7,3.6,250,'vaso','🥛'],
['Leche semidesnatada','leche|leche semi|semidesnatada',46,3.2,4.7,1.6,250,'vaso','🥛'],
['Leche desnatada','desnatada',35,3.4,4.9,0.2,250,'vaso','🥛'],
['Tortilla de patatas','tortilla|tortilla de patata|pincho de tortilla|pincho tortilla',185,6.5,14,11,130,'pincho','🍳'],
['Croqueta','croqueta|croquetas',235,7,22,13,35,'unidad','🧆'],
['Patatas bravas','bravas|patatas bravas',220,3,22,14,200,'ración','🍟'],
['Patatas fritas de bolsa','patatas de bolsa|chips|patatas fritas de bolsa|bolsa de patatas',540,6,50,35,40,'bolsa pequeña','🥔'],
['Patatas fritas','patatas fritas|patatas|fritas',300,3.4,36,15,150,'ración','🍟'],
['Aceitunas','aceitunas|olivas',145,1,4,15,40,'platito','🫒'],
['Jamón serrano','jamon|jamón|serrano|iberico|ibérico',240,30,0,13,50,'ración','🍖'],
['Chorizo','chorizo|salchichon|salchichón|fuet|embutido',450,24,2,38,40,'ración','🌭'],
['Queso curado','queso curado|queso manchego|manchego|queso semi|queso',400,26,0.5,33,40,'tapa','🧀'],
['Queso fresco','queso fresco|burgos|queso de burgos',115,12,4,6,60,'tarrina','🧀'],
['Montadito','montadito|serranito|bocata pequeño',260,11,28,11,90,'unidad','🥖'],
['Bocadillo','bocadillo|bocata|bocadillo de',260,11,33,9,200,'bocadillo','🥖'],
['Sandwich mixto','sandwich|sándwich|mixto|bikini',270,13,27,12,130,'unidad','🥪'],
['Pizza','pizza|porcion de pizza|porción de pizza',265,11,33,10,110,'porción','🍕'],
['Hamburguesa','hamburguesa|burger|big mac|whopper',250,13,23,12,220,'unidad','🍔'],
['Kebab','kebab|durum|dürüm|shawarma',215,12,19,10,350,'unidad','🌯'],
['Perrito caliente','perrito|hot dog|frankfurt',290,10,25,17,120,'unidad','🌭'],
['Nuggets de pollo','nuggets|pollo frito|alitas|tiras de pollo',270,15,16,16,120,'ración','🍗'],
['Calamares','calamares|rabas|bocadillo de calamares',190,12,14,9,150,'ración','🦑'],
['Ensaladilla rusa','ensaladilla|ensaladilla rusa',180,4,10,14,150,'ración','🥗'],
['Empanada','empanada|empanadilla',290,9,30,15,120,'porción','🥟'],
['Paella','paella|arroz con|arroz',160,7,22,5,300,'plato','🥘'],
['Macarrones con tomate','macarrones|espaguetis|pasta|lasaña|lasagna',150,5,22,4.5,300,'plato','🍝'],
['Lentejas','lentejas|garbanzos|cocido|fabada|potaje',110,7,14,3,300,'plato','🍲'],
['Pollo asado','pollo asado|pollo|pechuga',190,27,0,9,200,'ración','🍗'],
['Filete de ternera','filete|ternera|chuleta|entrecot|carne',190,26,0,10,180,'filete','🥩'],
['Salmón','salmon|salmón',200,20,0,13,150,'filete','🐟'],
['Huevo','huevo|huevos|huevo frito|revuelto',145,12.5,0.7,10,60,'unidad','🥚'],
['Pan','pan|barra|tostada|baguette',260,9,50,2,60,'rebanada / trozo','🍞'],
['Plátano','platano|plátano|banana',95,1.2,20,0.3,120,'unidad','🍌'],
['Manzana','manzana|pera',52,0.3,12,0.2,180,'unidad','🍎'],
['Naranja','naranja|mandarina|clementina',45,0.9,9,0.2,180,'unidad','🍊'],
['Fruta','fruta|melon|melón|sandia|sandía|piña|kiwi|fresas|uvas|melocoton|melocotón',50,0.7,11,0.2,150,'pieza / ración','🍑'],
['Yogur natural','yogur|yogurt|danone',60,3.5,5,3,125,'unidad','🥛'],
['Yogur proteico','yogur proteico|+proteinas|proteínas|skyr|griego 0',65,10,4,0.3,120,'unidad','🥛'],
['Frutos secos','frutos secos|nueces|almendras|cacahuetes|anacardos|pistachos|pipas',600,20,15,52,30,'puñado','🥜'],
['Chocolate','chocolate|onza|bombon|bombón|kitkat|kinder|nutella',545,6,55,32,20,'onza / porción','🍫'],
['Galletas','galletas|galleta|oreo|digestive|maria|maría',470,6,68,19,10,'galleta','🍪'],
['Croissant','croissant|cruasan|bollo|napolitana|bolleria|bollería',410,8,45,21,60,'unidad','🥐'],
['Donut','donut|dónut|rosquilla|berlina',420,6,48,22,55,'unidad','🍩'],
['Magdalena','magdalena|muffin|bizcocho|tarta|pastel',420,6,52,20,45,'unidad','🧁'],
['Churros','churros|porras|churro',350,4,40,19,100,'ración (4-5)','🥨'],
['Helado','helado|polo|cucurucho|magnum',210,3.5,25,11,100,'unidad / bola','🍦'],
['Palomitas','palomitas|popcorn',480,9,58,23,60,'bolsa / cubo pequeño','🍿'],
['Gominolas','gominolas|chuches|golosinas|caramelos|haribo',340,6,77,0,50,'bolsita','🍬'],
['Cereales de desayuno','cereales|corn flakes|muesli|granola',380,8,75,5,40,'bol','🥣'],
['Tortitas de arroz','tortitas de arroz|tortita',385,8,80,3,10,'unidad','🍘'],
['Hummus','hummus|humus',250,7,14,18,50,'ración','🥙'],
['Guacamole','guacamole|aguacate',160,2,8,15,60,'ración','🥑'],
['Nachos','nachos|doritos|totopos',500,7,60,25,50,'ración','🌮'],
['Sushi','sushi|maki|nigiri',150,6,28,1.5,30,'pieza','🍣'],
['Batido de proteína','batido de proteina|batido de proteína|whey|proteina en polvo',380,75,8,5,30,'cacito (30 g)','🥤'],
['Barrita de proteína','barrita|barrita de proteina|barrita proteica',360,30,35,12,55,'unidad','🍫'],
['Aceite de oliva','aceite',884,0,0,100,10,'cucharada','🫒'],
['Mayonesa','mayonesa|alioli|salsa',680,1,2,75,15,'cucharada','🥫'],
['Azúcar','azucar|azúcar|sobre de azucar',400,0,100,0,8,'sobre','🍬'],
['Miel','miel|mermelada',300,0.3,75,0,15,'cucharada','🍯'],
];
// Calcula a partir de un texto: «150 g de patatas fritas», «2 croquetas», «media pizza», «un tercio».
(function(){
  const N=s=>String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  const WORDS={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,media:0.5,medio:0.5};
  window.calcFood=function(text){
    const t=N(text).trim();if(!t)return null;
    let grams=null,count=null;
    const g=/(\d+(?:[.,]\d+)?)\s*(kg|kilo|g|gr|gramos|ml|cl|l|litro)s?\b/.exec(t);
    if(g){const v=parseFloat(g[1].replace(',','.'));const u=g[2];grams=u==='kg'||u==='kilo'||u==='l'||u==='litro'?v*1000:u==='cl'?v*10:v}
    else{const c=/(^|\s)(\d+(?:[.,]\d+)?)(\s|$)/.exec(t);if(c)count=parseFloat(c[2].replace(',','.'));else{for(const w of t.split(/\s+/))if(WORDS[w]!=null){count=WORDS[w];break}}}
    let best=null,bs=0;
    for(const f of window.FOODS){for(const k of f[1].split('|')){const kk=N(k);if(kk.length<3)continue;const re=new RegExp('(^|[^a-z])'+kk.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(s|es)?([^a-z]|$)');if(re.test(t)&&kk.length>bs){bs=kk.length;best=f}}}
    if(!best)return null;
    const [n,,kcal,p,c,fat,pg,pl,e]=best;
    const gr=grams!=null?grams:(count!=null?count:1)*pg;
    const k=x=>Math.round(x*gr/100);
    const what=grams!=null?Math.round(grams)+(/(ml|cl|l\b|litro)/.test(t)?' ml':' g'):(count!=null&&count!==1?String(count).replace('.',',')+' × ':'')+pl;
    return {e,n,kcal:Math.round(kcal*gr/100/5)*5,p:k(p),c:k(c),f:k(fat),gr:Math.round(gr),what,per100:kcal,portion:pg};
  };
})();
