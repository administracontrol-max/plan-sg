'use strict';
// Biblioteca de ejercicios y generador de entrenos según tiempo (30/60/90 min) y ganas.
// Ganas: pocas = máquinas guiadas (M) · normales = mezcla de máquinas, mancuernas y poleas (X) · muchas = barras,
// mancuernas y ejercicios más exigentes (L). Fotos: free-exercise-db (dominio público) en /ex/<clave>-0/1.jpg.
// Formato: clave: [nombre, tipo (kg|bw|time), nivel (M|X|L), [pasos]]
window.WLIB={
 machpress:['Press de pecho en máquina','kg','M',['Ajusta el asiento para que las asas queden a la altura del pecho.','Empuja hasta casi estirar los brazos y vuelve despacio sin soltar el peso.']],
 leverchest:['Press de pecho en máquina convergente','kg','M',['Espalda pegada al respaldo y pies firmes.','Empuja las asas hacia delante juntándolas y vuelve controlando.']],
 smithbench:['Press de banca en multipower','kg','M',['Túmbate con la barra a la altura del pecho y desbloquéala girando las muñecas.','Baja hasta rozar el pecho y empuja hacia arriba.']],
 leverincline:['Press inclinado en máquina','kg','M',['Asiento ajustado para que las asas queden a la altura de la parte alta del pecho.','Empuja hacia arriba y adelante y vuelve despacio.']],
 smithincline:['Press inclinado en multipower','kg','M',['Banco a 30º bajo la barra del multipower.','Baja la barra a la parte alta del pecho y empuja.']],
 leverdecline:['Press declinado en máquina','kg','M',['Siéntate con la espalda apoyada y las asas a la altura del pecho bajo.','Empuja hacia abajo y adelante y vuelve controlando.']],
 butterfly:['Contractora (pec deck)','kg','M',['Brazos abiertos con los codos ligeramente flexionados.','Junta las asas delante del pecho apretando y abre despacio.']],
 dbbench:['Press de banca con mancuernas','kg','X',['Túmbate con una mancuerna en cada mano a los lados del pecho.','Empuja hacia arriba juntándolas y baja despacio.']],
 cablepress:['Press de pecho en polea','kg','X',['De pie entre las poleas, asas a la altura del pecho y un pie adelantado.','Empuja hacia delante hasta estirar los brazos y vuelve.']],
 inclinedb:['Press inclinado con mancuernas','kg','X',['Banco a 30º, mancuernas a la altura del pecho.','Empuja hacia arriba hasta casi tocarlas y baja controlando.']],
 dbfly:['Aperturas con mancuernas','kg','X',['Tumbado, mancuernas arriba con los codos un poco flexionados.','Abre los brazos en arco hasta notar el estiramiento y vuelve a cerrar.']],
 inclinefly:['Aperturas inclinadas con mancuernas','kg','X',['Banco a 30º, mancuernas arriba con los codos algo flexionados.','Abre en arco y cierra apretando el pecho.']],
 cablecross:['Cruces en polea alta','kg','X',['Poleas altas, un paso adelante y el pecho fuera.','Lleva las asas hacia abajo y al centro, cruzando las manos, y vuelve despacio.']],
 lowcross:['Cruces en polea baja','kg','X',['Poleas bajas, brazos abajo y algo flexionados.','Sube las asas en arco hasta la altura del pecho y baja controlando.']],
 pushups:['Flexiones','bw','X',['Manos algo más abiertas que los hombros y cuerpo recto.','Baja el pecho casi al suelo y empuja. Si cuesta, apoya las rodillas.']],
 benchpress:['Press de banca con barra','kg','L',['Ojos bajo la barra, pies firmes y omóplatos juntos.','Baja la barra al pecho controlando y empuja con fuerza.']],
 inclinebar:['Press inclinado con barra','kg','L',['Banco a 30º, agarre algo más ancho que los hombros.','Baja la barra a la parte alta del pecho y empuja.']],
 declinebar:['Press declinado con barra','kg','L',['Túmbate en el banco declinado con las piernas sujetas.','Baja la barra a la parte baja del pecho y empuja.']],
 dipschest:['Fondos en paralelas (pecho)','bw','L',['Agarra las paralelas e inclina el cuerpo hacia delante.','Baja hasta que los codos formen 90º y sube empujando.']],
 machcurl:['Curl de bíceps en máquina','kg','M',['Brazos apoyados en el cojín y asas agarradas.','Sube doblando los codos y baja despacio.']],
 machpreacher:['Curl predicador en máquina','kg','M',['Axilas pegadas al cojín y brazos estirados.','Sube apretando el bíceps y baja sin estirar del todo de golpe.']],
 cablehammer:['Curl martillo en polea con cuerda','kg','M',['Polea baja con cuerda y codos pegados al cuerpo.','Sube la cuerda con las palmas enfrentadas y baja despacio.']],
 dbcurl:['Curl de bíceps con mancuernas','kg','X',['De pie, mancuernas a los lados con las palmas hacia delante.','Sube doblando los codos sin mover los hombros y baja despacio.']],
 hammer:['Curl martillo con mancuernas','kg','X',['Mancuernas a los lados con las palmas mirándose.','Sube sin girar las muñecas y baja controlando.']],
 cablecurl:['Curl de bíceps en polea','kg','X',['Polea baja con barra, codos pegados al cuerpo.','Sube la barra hasta el pecho y baja despacio.']],
 cablepreacher:['Curl predicador en polea','kg','X',['Banco predicador delante de la polea baja.','Sube la barra apretando el bíceps y baja controlando.']],
 inclinecurl:['Curl inclinado con mancuernas','kg','X',['Sentado en banco inclinado, brazos colgando.','Sube las mancuernas sin adelantar los codos y baja.']],
 concentration:['Curl concentrado','kg','X',['Sentado, codo apoyado en la cara interna del muslo.','Sube la mancuerna hacia el hombro y baja despacio.']],
 barcurl:['Curl de bíceps con barra','kg','L',['De pie, barra con agarre por debajo a la anchura de los hombros.','Sube sin balancear el cuerpo y baja controlando.']],
 ezcurl:['Curl con barra Z','kg','L',['Agarra la barra Z por la parte curva.','Sube con los codos quietos y baja despacio.']],
 preacher:['Curl predicador con barra','kg','L',['Brazos apoyados en el banco predicador.','Sube la barra y baja hasta casi estirar los brazos.']],
 closeez:['Curl con barra Z agarre cerrado','kg','L',['Agarre estrecho en la barra Z.','Sube apretando y baja controlando.']],
 chinup:['Dominadas supinas (palmas hacia ti)','bw','L',['Cuélgate de la barra con las palmas mirando hacia ti.','Sube hasta pasar la barbilla y baja del todo. Si cuesta, usa la máquina asistida o una goma.']],
 abmachine:['Crunch en máquina','kg','M',['Siéntate y agarra las asas junto a los hombros.','Encógete llevando el pecho hacia las rodillas y vuelve despacio.']],
 cablecrunch:['Crunch en polea alta','kg','M',['De rodillas frente a la polea, cuerda junto a la cabeza.','Encógete llevando los codos a los muslos y sube controlando.']],
 plank:['Plancha','time','M',['Apoya antebrazos y puntas de los pies.','Cuerpo recto y abdomen apretado sin hundir la cadera.']],
 oblcable:['Crunch en polea con giro','kg','X',['De rodillas frente a la polea alta con la cuerda.','Encógete girando hacia un lado y alterna.']],
 wcrunch:['Crunch con peso','kg','X',['Tumbado con un disco o balón en el pecho.','Sube los hombros del suelo apretando el abdomen y baja.']],
 russian:['Giros rusos','bw','X',['Sentado con el tronco inclinado y los pies levantados si puedes.','Gira el tronco de un lado a otro tocando el suelo.']],
 deadbug:['Bicho muerto (dead bug)','bw','X',['Tumbado boca arriba con brazos arriba y rodillas a 90º.','Estira a la vez el brazo y la pierna contrarios sin despegar la zona lumbar.']],
 sidebend:['Inclinaciones laterales con mancuerna','kg','X',['De pie con una mancuerna en una mano.','Inclínate hacia ese lado y vuelve apretando el costado contrario.']],
 hanging:['Elevaciones de piernas colgado','bw','L',['Cuélgate de la barra con los brazos estirados.','Sube las piernas sin balancearte y baja despacio.']],
 abroller:['Rueda abdominal','bw','L',['De rodillas con la rueda delante.','Rueda hacia delante con el abdomen apretado y vuelve sin arquear la espalda.']],
 mountain:['Escaladores','time','L',['Posición de flexión con los brazos estirados.','Lleva las rodillas al pecho alternando rápido.']],
 declinecrunch:['Crunch declinado','bw','L',['Túmbate en el banco declinado con los pies sujetos.','Sube el tronco apretando el abdomen y baja controlando.']],
 pallof:['Press Pallof','kg','L',['De lado a la polea, asa pegada al pecho.','Estira los brazos al frente sin dejar que el cuerpo gire y vuelve.']],
 pulldown:['Jalón al pecho','kg','M',['Siéntate con los muslos sujetos y agarre ancho.','Baja la barra al pecho sacando pecho y sube despacio.']],
 vbar:['Jalón con agarre estrecho (V)','kg','M',['Agarre en V y pecho fuera.','Baja el agarre al pecho juntando los omóplatos y sube controlando.']],
 highrow:['Remo alto en máquina','kg','M',['Pecho apoyado y asas arriba.','Tira hacia abajo y atrás llevando los codos pegados.']],
 isorow:['Remo en máquina','kg','M',['Pecho apoyado en el cojín.','Tira de las asas hacia ti juntando los omóplatos y vuelve.']],
 seatedrow:['Remo sentado en polea','kg','M',['Sentado con las rodillas algo flexionadas y espalda recta.','Tira del agarre hacia el ombligo y vuelve estirando los brazos.']],
 hyperext:['Hiperextensiones (lumbar)','bw','M',['Cadera apoyada en el banco y pies sujetos.','Baja el tronco y sube hasta quedar recto, sin pasarte.']],
 closepull:['Jalón agarre cerrado','kg','X',['Agarre estrecho con las palmas hacia delante.','Baja al pecho y sube despacio.']],
 underpull:['Jalón supino','kg','X',['Agarre con las palmas hacia ti a la anchura de los hombros.','Baja la barra al pecho y sube controlando.']],
 dbrow:['Remo con mancuerna a una mano','kg','X',['Rodilla y mano apoyadas en el banco, espalda recta.','Sube la mancuerna hacia la cadera y baja despacio.']],
 straightarm:['Pullover en polea (brazos rectos)','kg','X',['De pie frente a la polea alta, brazos estirados.','Baja la barra hasta los muslos con los brazos rectos y sube.']],
 facepull:['Face pull','kg','X',['Polea alta con cuerda a la altura de la cara.','Tira hacia la cara abriendo los codos y vuelve.']],
 dbshrug:['Encogimientos con mancuernas','kg','X',['De pie con una mancuerna en cada mano.','Sube los hombros hacia las orejas, aguanta 1 segundo y baja.']],
 pullups:['Dominadas','bw','L',['Cuélgate con agarre algo más ancho que los hombros.','Sube hasta pasar la barbilla y baja del todo. Si cuesta, usa la asistida o una goma.']],
 wpullups:['Dominadas lastradas','kg','L',['Con un cinturón y peso colgando.','Sube hasta pasar la barbilla y baja controlando.']],
 barrow:['Remo con barra','kg','L',['Inclina el tronco con la espalda recta y la barra colgando.','Tira de la barra hacia el ombligo y baja despacio.']],
 tbar:['Remo en T','kg','L',['Piernas a los lados de la barra, espalda recta.','Tira del agarre hacia el pecho y baja controlando.']],
 revrow:['Remo con barra agarre supino','kg','L',['Tronco inclinado y palmas hacia arriba.','Tira hacia la parte baja del abdomen y baja.']],
 deadlift:['Peso muerto','kg','L',['Barra pegada a las espinillas, espalda recta y pecho fuera.','Sube empujando el suelo con las piernas y baja la barra pegada al cuerpo.']],
 goodmorning:['Buenos días con barra','kg','L',['Barra sobre los hombros y rodillas algo flexionadas.','Inclina el tronco llevando la cadera atrás con la espalda recta y sube.']],
 dipmachine:['Fondos en máquina','kg','M',['Siéntate y agarra las asas a los lados.','Empuja hacia abajo hasta estirar los brazos y sube despacio.']],
 machtri:['Extensión de tríceps en máquina','kg','M',['Brazos apoyados en el cojín.','Estira los brazos empujando y vuelve controlando.']],
 rope:['Extensión de tríceps en polea con cuerda','kg','M',['Polea alta con cuerda y codos pegados al cuerpo.','Estira los brazos separando la cuerda abajo y sube despacio.']],
 pushdown:['Extensión de tríceps en polea con barra','kg','X',['Polea alta con barra, codos pegados.','Empuja hasta estirar los brazos y sube controlando.']],
 ohrope:['Extensión de tríceps por encima de la cabeza','kg','X',['De espaldas a la polea con la cuerda detrás de la cabeza.','Estira los brazos hacia delante y arriba y vuelve.']],
 seatedtri:['Press francés sentado con mancuerna','kg','X',['Sentado, una mancuerna con las dos manos detrás de la cabeza.','Estira los brazos hacia arriba y baja despacio.']],
 benchdips:['Fondos en banco','bw','X',['Manos en el borde del banco y piernas estiradas.','Baja doblando los codos y sube empujando.']],
 closebench:['Press de banca agarre cerrado','kg','L',['Agarre a la anchura de los hombros.','Baja la barra al pecho con los codos pegados y empuja.']],
 skull:['Press francés con barra Z','kg','L',['Tumbado con la barra Z sobre la frente.','Estira los brazos sin mover los codos y baja despacio.']],
 lyingtri:['Press francés tumbado','kg','L',['Tumbado con los brazos estirados sujetando la barra.','Baja la barra detrás de la cabeza doblando los codos y sube.']],
 legpress:['Prensa de piernas','kg','M',['Pies a la anchura de los hombros en la plataforma.','Baja hasta que las rodillas formen 90º y empuja sin bloquear.']],
 hack:['Sentadilla hack en máquina','kg','M',['Espalda pegada al respaldo y pies a media plataforma.','Baja hasta 90º y sube empujando con los talones.']],
 smithsquat:['Sentadilla en multipower','kg','M',['Barra sobre los hombros y pies un poco adelantados.','Baja como si te sentaras y sube.']],
 lyingsquat:['Sentadilla en máquina tumbada','kg','M',['Hombros bajo los cojines y pies en la plataforma.','Baja controlando y empuja.']],
 levdead:['Peso muerto en máquina','kg','M',['Pies bajo las asas, espalda recta.','Sube estirando cadera y piernas y baja controlando.']],
 legext:['Extensión de cuádriceps','kg','M',['Rodillas alineadas con el eje de la máquina.','Estira las piernas, aguanta 1 segundo y baja despacio.']],
 seatedcurl:['Curl femoral sentado','kg','M',['Rodillo sobre los tobillos y muslos sujetos.','Dobla las rodillas llevando los talones abajo y vuelve despacio.']],
 lyingcurl:['Curl femoral tumbado','kg','M',['Boca abajo con el rodillo sobre los tobillos.','Lleva los talones al glúteo y baja controlando.']],
 seatedcalf:['Gemelo sentado','kg','M',['Rodillas bajo el cojín y puntas en el escalón.','Sube los talones todo lo que puedas y baja estirando.']],
 standcalf:['Gemelo de pie en máquina','kg','M',['Hombros bajo los cojines y puntas en el escalón.','Sube de puntillas y baja estirando el gemelo.']],
 presscalf:['Gemelo en prensa','kg','M',['Puntas de los pies en el borde de la plataforma.','Empuja con las puntas y vuelve estirando.']],
 abductor:['Abductores en máquina (abrir)','kg','M',['Sentado con las piernas por dentro de los cojines.','Abre las piernas y vuelve despacio.']],
 adductor:['Aductores en máquina (cerrar)','kg','M',['Sentado con las piernas por fuera de los cojines.','Cierra las piernas apretando y abre controlando.']],
 goblet:['Sentadilla goblet','kg','X',['Sujeta una pesa rusa o mancuerna pegada al pecho.','Baja como si te sentaras con la espalda recta y sube.']],
 kbsingle:['Peso muerto a una pierna con pesa rusa','kg','X',['De pie sobre una pierna con la pesa en la mano contraria.','Inclínate llevando la otra pierna atrás y sube.']],
 lunges:['Zancadas con mancuernas','kg','X',['Mancuernas a los lados.','Da un paso largo y baja la rodilla de atrás casi al suelo. Alterna.']],
 stepups:['Subidas al banco con mancuernas','kg','X',['Frente a un banco con una mancuerna en cada mano.','Sube con una pierna empujando con el talón y baja. Alterna.']],
 kickback:['Patada de glúteo','bw','X',['A cuatro patas.','Lleva una pierna hacia atrás y arriba apretando el glúteo y vuelve.']],
 cableadd:['Aductor en polea','kg','X',['De lado a la polea baja con la tobillera.','Lleva la pierna hacia la otra cruzando y vuelve.']],
 squat:['Sentadilla con barra','kg','L',['Barra sobre los trapecios, pies a la anchura de los hombros.','Baja con la espalda recta hasta muslos paralelos y sube.']],
 frontsquat:['Sentadilla frontal','kg','L',['Barra apoyada delante de los hombros y codos altos.','Baja con el tronco erguido y sube.']],
 rdl:['Peso muerto rumano','kg','L',['Barra en las manos y rodillas algo flexionadas.','Baja la barra pegada a las piernas llevando la cadera atrás y sube.']],
 sumo:['Peso muerto sumo','kg','L',['Piernas muy abiertas y agarre por dentro.','Sube empujando el suelo con la espalda recta.']],
 walklunge:['Zancadas caminando con barra','kg','L',['Barra sobre los hombros.','Avanza dando pasos largos y bajando la rodilla de atrás.']],
 barlunge:['Zancadas con barra','kg','L',['Barra sobre los hombros.','Da un paso adelante, baja y vuelve. Alterna.']],
 glutham:['Curl nórdico / glute ham','bw','L',['Tobillos sujetos en la máquina.','Baja el tronco controlando con los femorales y sube.']],
 hipthrust:['Hip thrust con barra','kg','L',['Espalda alta apoyada en el banco y barra sobre la cadera.','Sube la cadera apretando el glúteo y baja.']],
 glutebridge:['Puente de glúteo con barra','kg','L',['Tumbado en el suelo con la barra sobre la cadera.','Sube la cadera apretando el glúteo y baja.']],
 machohp:['Press de hombro en máquina','kg','M',['Asas a la altura de los hombros.','Empuja hacia arriba y baja despacio.']],
 levohp:['Press de hombro en máquina convergente','kg','M',['Espalda apoyada y asas junto a los hombros.','Empuja arriba sin bloquear y baja controlando.']],
 smithohp:['Press militar en multipower','kg','M',['Sentado bajo la barra del multipower.','Empuja hacia arriba y baja hasta la barbilla.']],
 cablelat:['Elevaciones laterales en polea','kg','M',['De lado a la polea baja, asa en la mano contraria.','Sube el brazo hasta la altura del hombro y baja despacio.']],
 revmachine:['Pájaro en máquina (deltoides posterior)','kg','M',['Pecho contra el respaldo de la contractora.','Abre los brazos hacia atrás y vuelve.']],
 dbohp:['Press de hombro con mancuernas','kg','X',['Sentado con las mancuernas a la altura de las orejas.','Empuja hacia arriba y baja controlando.']],
 arnold:['Press Arnold','kg','X',['Mancuernas delante de la cara con las palmas hacia ti.','Sube girando las palmas hacia delante y baja deshaciendo el giro.']],
 lateral:['Elevaciones laterales con mancuernas','kg','X',['De pie con las mancuernas a los lados.','Sube los brazos hasta la altura de los hombros y baja despacio.']],
 frontraise:['Elevaciones frontales con mancuerna','kg','X',['Mancuernas delante de los muslos.','Sube un brazo al frente hasta el hombro y alterna.']],
 revfly:['Pájaro con mancuernas','kg','X',['Inclinado hacia delante con la espalda recta.','Abre los brazos hacia los lados y baja.']],
 military:['Press militar con barra de pie','kg','L',['Barra a la altura de la clavícula y abdomen apretado.','Empuja por encima de la cabeza y baja controlando.']],
 pushpress:['Push press','kg','L',['Barra delante de los hombros.','Flexiona un poco las piernas y empuja la barra arriba con impulso.']],
 upright:['Remo al mentón con barra','kg','L',['Barra delante de los muslos con agarre medio.','Sube la barra hasta el pecho llevando los codos arriba y baja.']],
 reardelt:['Pájaro apoyado en banco','kg','L',['Frente apoyada en un banco inclinado.','Abre los brazos hacia los lados apretando la espalda alta.']],
 kbthruster:['Thruster con pesa rusa','kg','X',['Pesas rusas a la altura de los hombros.','Haz una sentadilla y al subir empuja las pesas arriba.']],
 kbhighpull:['Tirón alto sumo con pesa rusa','kg','X',['Piernas abiertas y la pesa entre los pies.','Sube estirando las piernas y tira de la pesa hasta el pecho.']],
 cleanpress:['Cargada y press','kg','L',['Barra en el suelo y espalda recta.','Súbela de un tirón a los hombros y empújala por encima de la cabeza.']],
 powerclean:['Cargada de potencia','kg','L',['Barra en el suelo, agarre a la anchura de los hombros.','Tira explosivo y recibe la barra sobre los hombros.']],
 rowing:['Remo ergómetro','time','M',['Empuja con las piernas y luego tira con los brazos.','Ritmo constante y espalda recta.']],
 spider:['Plancha araña','time','X',['Posición de plancha.','Lleva una rodilla hacia el codo del mismo lado y alterna.']],
 sled:['Empuje de trineo','time','L',['Agarra el trineo con los brazos estirados.','Empuja con pasos cortos y potentes.']],
};
// Grupos de cada día: [nombre del hueco, [máquinas], [mezcla], [libre/exigente], tipo (c=compuesto, a=aislamiento)]
const P1=['Pecho',['machpress','leverchest','smithbench'],['dbbench','cablepress','pushups'],['benchpress','declinebar'],'c'];
const P2=['Pecho alto',['leverincline','smithincline'],['inclinedb','inclinefly'],['inclinebar'],'c'];
const P3=['Pecho aislado',['butterfly','leverdecline'],['dbfly','cablecross','lowcross'],['dipschest','cablecross','inclinefly'],'a'];
const B1=['Bíceps',['machcurl','machpreacher'],['dbcurl','cablecurl','cablepreacher'],['barcurl','ezcurl','preacher'],'a'];
const B2=['Bíceps 2',['cablehammer','machpreacher'],['hammer','inclinecurl','concentration'],['chinup','closeez','hammer'],'a'];
const A1=['Abdomen',['abmachine','cablecrunch'],['oblcable','wcrunch','deadbug'],['hanging','abroller','declinecrunch'],'a'];
const A2=['Core',['plank','cablecrunch'],['russian','sidebend','deadbug'],['mountain','pallof','abroller'],'a'];
const E1=['Espalda (jalón)',['pulldown','vbar','highrow'],['closepull','underpull','pulldown'],['pullups','wpullups','chinup'],'c'];
const E2=['Espalda (remo)',['isorow','seatedrow'],['dbrow','seatedrow'],['barrow','tbar','revrow'],'c'];
const E3=['Espalda 3',['seatedrow','highrow'],['straightarm','facepull','dbrow'],['deadlift','tbar','barrow'],'c'];
const E4=['Lumbar y trapecio',['hyperext'],['dbshrug','hyperext'],['goodmorning','dbshrug'],'a'];
const T1=['Tríceps',['dipmachine','machtri'],['pushdown','rope'],['closebench','skull'],'a'];
const T2=['Tríceps 2',['rope','machtri'],['ohrope','seatedtri','benchdips'],['lyingtri','dipschest','skull'],'a'];
const L1=['Pierna (empuje)',['legpress','hack','smithsquat','lyingsquat'],['goblet','legpress'],['squat','frontsquat'],'c'];
const L2=['Femoral (bisagra)',['levdead','lyingcurl'],['kbsingle','rdl'],['rdl','sumo','deadlift'],'c'];
const L3=['Pierna unilateral',['smithsquat','legpress'],['lunges','stepups'],['walklunge','barlunge'],'c'];
const L4=['Cuádriceps',['legext'],['legext','goblet'],['legext','frontsquat'],'a'];
const L5=['Femoral',['seatedcurl','lyingcurl'],['lyingcurl','seatedcurl'],['glutham','lyingcurl'],'a'];
const L6=['Gemelo',['seatedcalf','standcalf','presscalf'],['standcalf','presscalf'],['standcalf','seatedcalf'],'a'];
const L7=['Glúteo',['abductor','adductor'],['kickback','cableadd','abductor'],['hipthrust','glutebridge'],'a'];
const H1=['Hombro (press)',['machohp','levohp','smithohp'],['dbohp','arnold'],['military','pushpress','arnold'],'c'];
const H2=['Hombro lateral',['cablelat'],['lateral','cablelat'],['upright','lateral'],'a'];
const H3=['Hombro posterior',['revmachine'],['facepull','revfly'],['reardelt','facepull'],'a'];
const H4=['Hombro frontal / trapecio',['cablelat','revmachine'],['frontraise','dbshrug'],['upright','dbshrug'],'a'];
const F1=['Cuerpo completo',['legpress','levdead'],['kbthruster','kbhighpull','goblet'],['cleanpress','powerclean','frontsquat'],'c'];
const F2=['Tirón',['seatedrow','pulldown'],['dbrow','closepull'],['barrow','pullups'],'c'];
const F3=['Final intenso',['rowing'],['spider','mountain'],['sled','mountain'],'a'];
// Orden = prioridad: con 30 min se hacen los 4 primeros, con 60 los 6 primeros y con 90 todos.
window.WDAYS={
 d1:[P1,P2,B1,P3,B2,A1,P3,A2],
 d2:[E1,E2,T1,E3,T2,E4,T1,A1],
 d3:[L1,L2,L3,L5,L4,L6,L7,A2],
 d4:[H1,F1,H2,F2,H3,H4,F3,A1],
};
window.CARDIO={
 mods:[['bici','🚴 Bici'],['natacion','🏊 Natación'],['running','🏃 Running'],['eliptica','〰️ Elíptica'],['remo','🚣 Remo']],
 plan:{
  baja:['Ritmo suave y constante','Puedes hablar sin ahogarte (zona 2). Lo importante es moverse.'],
  normal:['Progresivo','Empieza suave 10 min, ve subiendo poco a poco y termina con 5 min suaves.'],
  alta:['Intervalos','Calienta 10 min. Luego repite: 1 min fuerte + 1 min suave (8-12 veces). Termina con 5 min suaves.'],
 },
};
(function(){
  const weekNo=d=>Math.floor((d-new Date(2024,0,1))/(7*864e5));
  window.WVARIANT=dateStr=>{const [y,m,dd]=dateStr.split('-').map(Number);return Math.floor(weekNo(new Date(y,m-1,dd))/2)};
  // Genera la sesión: lista de ejercicios con series y repeticiones.
  window.genWorkout=function(rid,len,en,seed,dateStr){
    const slots=window.WDAYS[rid];if(!slots)return null;
    const T=Number(len)||60;const n=T<=30?4:T<=60?6:8;
    const v=window.WVARIANT(dateStr)+(Number(seed)||0);
    const used=new Set();const ex=[];
    slots.slice(0,n).forEach((sl,i)=>{
      const lv=en==='baja'?1:en==='alta'?3:(i%3===0?3:i%3===1?2:1); // normales: mezcla
      let pool=sl[lv].length?sl[lv]:sl[2];
      let k=null;for(let j=0;j<pool.length;j++){const c=pool[(v+i+j)%pool.length];if(!used.has(c)){k=c;break}}
      if(!k){const all=[...sl[1],...sl[2],...sl[3]];k=all.find(c=>!used.has(c));}
      if(!k)return;used.add(k);
      const L=window.WLIB[k];const t=L[1];const comp=sl[4]==='c';
      let s,r;
      if(en==='baja'){s=3;r=t==='time'?30:12}
      else if(en==='alta'){s=comp?4:3;r=t==='time'?45:comp?8:12}
      else{s=i===0?4:3;r=t==='time'?40:comp?10:12}
      if(T<=30)s=Math.min(s,3);
      if(t==='bw'&&r<10)r=10;
      const note=t==='time'?`${s} × ${r} seg`:`${s} × ${r}${comp&&en==='alta'?' (pesado, descansa 2 min)':en==='baja'?' (peso cómodo)':''}`;
      ex.push({key:k,n:L[0],t,s,r,lvl:L[2],g:sl[0],img:k,note});
    });
    let min=8+ex.reduce((a,e)=>a+e.s*(e.t==='time'?1.5:e.t==='bw'?2:en==='alta'&&e.lvl==='L'?3:2.5),0);
    let extra=0;if(T>=90&&min<85){extra=Math.round((90-min)/5)*5;min+=extra}
    return {ex,min:Math.round(min/5)*5,extra};
  };
})();
