import type { NameDisplayLanguage, NameMeaning } from './types';
import { communityText } from '../../locales';

/** Columns of the authored rows; community locales (de, it, pl, ko) are read from `src/locales/*.json`. */
const LANGUAGES: NameDisplayLanguage[] = ['en', 'fr', 'ja', 'ar', 'es', 'pt', 'zh', 'ru'];
/** Authored semantic messages; proper names never go through word replacement. */
const rows: Record<string, string[]> = {
  'old-town': ['Old Town', 'Vieux quartier', '旧市街', 'البلدة القديمة', 'Casco antiguo', 'Cidade velha', '老城区', 'Старый город'],
  'street-main': ['Main Street', 'Rue Principale', '大通り', 'الشارع الرئيسي', 'Calle Principal', 'Rua Principal', '主街', 'Главная улица'],
  'street-market': ['Market Street', 'Rue du Marché', '市場通り', 'شارع السوق', 'Calle del Mercado', 'Rua do Mercado', '市场街', 'Рыночная улица'],
  'street-ring': ['Ring Road', 'Rue de la Ceinture', '環状通り', 'الطريق الدائري', 'Calle de Ronda', 'Rua Circular', '环城路', 'Кольцевая улица'],
  'street-wall': ['Wall Street', 'Rue des Remparts', '城壁通り', 'شارع الأسوار', 'Calle de la Muralla', 'Rua das Muralhas', '城墙街', 'Крепостная улица'],
  'street-quay': ['Harbour Street', 'Rue du Port', '港通り', 'شارع الميناء', 'Calle del Puerto', 'Rua do Porto', '港口街', 'Портовая улица'],
  'street-bridge': ['Bridge Street', 'Rue du Pont', '橋通り', 'شارع الجسر', 'Calle del Puente', 'Rua da Ponte', '桥街', 'Мостовая улица'],
  'street-riverside': ['Riverside Street', 'Rue de la Rivière', '川沿い通り', 'شارع النهر', 'Calle del Río', 'Rua do Rio', '河滨街', 'Набережная улица'],
  'square-market': ['Market Square', 'Place du Marché', '市場広場', 'ساحة السوق', 'Plaza del Mercado', 'Praça do Mercado', '市场广场', 'Рыночная площадь'],
  'square-green': ['Village Green', 'Place Verte', '緑の広場', 'الساحة الخضراء', 'Plaza Verde', 'Praça Verde', '绿地广场', 'Зелёная площадь'],
  north: ['North', 'le Nord', '北', 'الشمال', 'Norte', 'Norte', '北', 'Север'],
  east: ['East', 'l’Est', '東', 'الشرق', 'Este', 'Leste', '东', 'Восток'],
  south: ['South', 'le Sud', '南', 'الجنوب', 'Sur', 'Sul', '南', 'Юг'],
  west: ['West', 'l’Ouest', '西', 'الغرب', 'Oeste', 'Oeste', '西', 'Запад'],
  tanner: ['Tanners', 'les Tanneurs', '皮なめし職人', 'الدباغين', 'Curtidores', 'Curtidores', '制革工', 'Кожевники'],
  dyer: ['Dyers', 'les Teinturiers', '染物職人', 'الصباغين', 'Tintoreros', 'Tintureiros', '染工', 'Красильщики'],
  smith: ['Blacksmiths', 'les Forgerons', '鍛冶職人', 'الحدادين', 'Herreros', 'Ferreiros', '铁匠', 'Кузнецы'],
  baker: ['Bakers', 'les Boulangers', 'パン職人', 'الخبازين', 'Panaderos', 'Padeiros', '面包师', 'Пекари'],
  fisher: ['Fishers', 'les Pêcheurs', '漁師', 'الصيادين', 'Pescadores', 'Pescadores', '渔民', 'Рыбаки'],
  potter: ['Potters', 'les Potiers', '陶工', 'الفخارين', 'Alfareros', 'Oleiros', '陶工', 'Гончары'],
  weaver: ['Weavers', 'les Tisserands', '織物職人', 'النساجين', 'Tejedores', 'Tecelões', '织工', 'Ткачи'],
  mason: ['Masons', 'les Maçons', '石工', 'البنائين', 'Albañiles', 'Pedreiros', '石匠', 'Каменщики'],
  butcher: ['Butchers', 'les Bouchers', '肉屋', 'الجزارين', 'Carniceros', 'Açougueiros', '屠夫', 'Мясники'],
  goldsmith: ['Goldsmiths', 'les Orfèvres', '金細工師', 'الصاغة', 'Orfebres', 'Ourives', '金匠', 'Ювелиры'],
  coppersmith: ['Coppersmiths', 'les Chaudronniers', '銅細工師', 'النحاسين', 'Caldereros', 'Caldeireiros', '铜匠', 'Медники'],
  carpenter: ['Carpenters', 'les Charpentiers', '大工', 'النجارين', 'Carpinteros', 'Carpinteiros', '木匠', 'Плотники'],
  ropemaker: ['Ropemakers', 'les Cordiers', '縄職人', 'الحبالين', 'Cordeleros', 'Cordoeiros', '绳匠', 'Канатчики'],
  saddler: ['Saddlers', 'les Selliers', '鞍職人', 'السراجين', 'Talabarteros', 'Seleiros', '鞍匠', 'Шорники'],
  spicer: ['Spice Merchants', 'les Épiciers', '香辛料商', 'العطارين', 'Especieros', 'Especieiros', '香料商', 'Торговцы пряностями'],
  bookseller: ['Booksellers', 'les Libraires', '書店', 'الوراقين', 'Libreros', 'Livreiros', '书商', 'Книготорговцы'],
  armourer: ['Armourers', 'les Armuriers', '甲冑師', 'السلاحين', 'Armeros', 'Armeiros', '甲匠', 'Оружейники'],
  merchant: ['Merchants', 'les Marchands', '商人', 'التجار', 'Mercaderes', 'Mercadores', '商人', 'Купцы'],
  miner: ['Miners', 'les Mineurs', '鉱夫', 'عمال المناجم', 'Mineros', 'Mineiros', '矿工', 'Шахтёры'],
  engineer: ['Engineers', 'les Ingénieurs', '技師', 'المهندسين', 'Ingenieros', 'Engenheiros', '工程师', 'Инженеры'],
  pilot: ['Pilots', 'les Pilotes', '操縦士', 'الطيارين', 'Pilotos', 'Pilotos', '飞行员', 'Пилоты'],
  hunter: ['Hunters', 'les Chasseurs', '猟師', 'الصيادين البريين', 'Cazadores', 'Caçadores', '猎人', 'Охотники'],
  healer: ['Healers', 'les Guérisseurs', '癒し手', 'المعالجين', 'Sanadores', 'Curandeiros', '医者', 'Целители'],
  well: ['Well', 'le Puits', '井戸', 'البئر', 'el Pozo', 'o Poço', '水井', 'Колодец'],
  fountain: ['Fountain', 'la Fontaine', '泉', 'النافورة', 'la Fuente', 'a Fonte', '泉', 'Фонтан'],
  mill: ['Mill', 'le Moulin', '水車', 'الطاحونة', 'el Molino', 'o Moinho', '磨坊', 'Мельница'],
  garden: ['Garden', 'les Jardins', '庭園', 'البستان', 'los Jardines', 'os Jardins', '花园', 'Сады'],
  orchard: ['Orchard', 'le Verger', '果樹園', 'الكرم', 'el Huerto', 'o Pomar', '果园', 'Яблоневый сад'],
  bath: ['Bathhouse', 'les Bains', '湯屋', 'الحمام', 'los Baños', 'os Banhos', '澡堂', 'Бани'],
  school: ['School', "l'École", '学校', 'المدرسة', 'la Escuela', 'a Escola', '学堂', 'Школа'],
  oven: ['Oven', 'le Four', 'かまど', 'الفرن', 'el Horno', 'o Forno', '炉灶', 'Печь'],
  granary: ['Granary', 'le Grenier', '米蔵', 'المخزن', 'el Granero', 'o Celeiro', '粮仓', 'Амбар'],
  inn: ['Inn', "l'Auberge", '宿屋', 'الخان', 'la Posada', 'a Estalagem', '客栈', 'Трактир'],
  bell: ['Bell', 'la Cloche', '鐘', 'الجرس', 'la Campana', 'o Sino', '钟楼', 'Колокол'],
  lantern: ['Lantern', 'la Lanterne', '灯籠', 'الفانوس', 'el Farol', 'a Lanterna', '灯笼', 'Фонарь'],
  palm: ['Palm Tree', 'les Palmiers', '椰子', 'النخيل', 'las Palmeras', 'as Palmeiras', '棕榈', 'Пальмы'],
  olive: ['Olive Tree', 'les Oliviers', 'オリーブ', 'الزيتون', 'los Olivos', 'as Oliveiras', '橄榄', 'Оливы'],
  cypress: ['Cypress', 'les Cyprès', '糸杉', 'السرو', 'los Cipreses', 'os Ciprestes', '柏树', 'Кипарисы'],
  plane: ['Plane Tree', 'les Platanes', '鈴懸', 'الدلب', 'los Plátanos', 'os Plátanos', '梧桐', 'Платаны'],
  willow: ['Willow', 'les Saules', '柳', 'الصفصاف', 'los Sauces', 'os Salgueiros', '杨柳', 'Ивы'],
  pine: ['Pine', 'les Pins', '松', 'الصنوبر', 'los Pinos', 'os Pinheiros', '松树', 'Сосны'],
  plum: ['Plum Tree', 'les Pruniers', '梅', 'البرقوق', 'los Ciruelos', 'as Ameixeiras', '梅花', 'Сливы'],
  cherry: ['Cherry Tree', 'les Cerisiers', '桜', 'الكرز', 'los Cerezos', 'as Cerejeiras', '樱花', 'Вишни'],
  bamboo: ['Bamboo', 'les Bambous', '竹', 'الخيزران', 'los Bambúes', 'os Bambus', '竹林', 'Бамбук'],
  lotus: ['Lotus', 'les Lotus', '蓮', 'اللوتس', 'los Lotos', 'os Lótus', '莲花', 'Лотосы'],
  jasmine: ['Jasmine', 'le Jasmin', '茉莉', 'الياسمين', 'el Jazmín', 'o Jasmim', '茉莉', 'Жасмин'],
  rose: ['Rose', 'les Roses', '薔薇', 'الورد', 'las Rosas', 'as Rosas', '玫瑰', 'Розы'],
  fig: ['Fig Tree', 'le Figuier', '無花果', 'التين', 'la Higuera', 'a Figueira', '无花果', 'Инжир'],
  mulberry: ['Mulberry', 'les Mûriers', '桑', 'التوت', 'las Moreras', 'as Amoreiras', '桑树', 'Шелковицы'],
  linden: ['Linden', 'les Tilleuls', '菩提樹', 'الزيزفون', 'los Tilos', 'as Tílias', '椴树', 'Липы'],
  oak: ['Oak', 'les Chênes', '樫', 'البلوط', 'los Robles', 'os Carvalhos', '橡树', 'Дубы'],
  stone: ['Stone', 'la Pierre', '石', 'الحجر', 'la Piedra', 'a Pedra', '石头', 'Камень'],
  tower: ['Tower', 'la Tour', '塔', 'البرج', 'la Torre', 'a Torre', '塔楼', 'Башня'],
  salt: ['Salt', 'le Sel', '塩', 'الملح', 'la Sal', 'o Sal', '盐', 'Соль'],
  silk: ['Silk', 'la Soie', '絹', 'الحرير', 'la Seda', 'a Seda', '丝绸', 'Шёлк'],
  gold: ['Gold', "l'Or", '黄金', 'الذهب', 'el Oro', 'o Ouro', '黄金', 'Золото'],
  horse: ['Horse', 'les Chevaux', '馬', 'الخيل', 'los Caballos', 'os Cavalos', '马', 'Кони'],
  ox: ['Ox', 'les Bœufs', '牛', 'الثور', 'los Bueyes', 'os Bois', '牛', 'Волы'],
  camel: ['Camel', 'les Chameaux', '駱駝', 'الجمال', 'los Camellos', 'os Camelos', '骆驼', 'Верблюды'],
  elephant: ['Elephant', "l'Éléphant", '象', 'الفيل', 'el Elefante', 'o Elefante', '大象', 'Слон'],
  dragon: ['Dragon', 'le Dragon', '龍', 'التنين', 'el Dragón', 'o Dragão', '龙', 'Дракон'],
  eagle: ['Eagle', "l'Aigle", '鷲', 'النسر', 'el Águila', 'a Águia', '鹰', 'Орёл'],
  lion: ['Lion', 'le Lion', '獅子', 'الأسد', 'el León', 'o Leão', '狮子', 'Лев'],
  wolf: ['Wolf', 'le Loup', '狼', 'الذئب', 'el Lobo', 'o Lobo', '狼', 'Волк'],
  crane: ['Crane', 'la Grue', '鶴', 'الكركي', 'la Grulla', 'o Grou', '仙鹤', 'Журавль'],
  serpent: ['Serpent', 'le Serpent', '蛇', 'الأفعى', 'la Serpiente', 'a Serpente', '蛇', 'Змея'],
  jaguar: ['Jaguar', 'le Jaguar', 'ジャガー', 'اليغور', 'el Jaguar', 'a Onça', '美洲豹', 'Ягуар'],
  condor: ['Condor', 'le Condor', 'コンドル', 'الكوندور', 'el Cóndor', 'o Condor', '神鹰', 'Кондор'],
  sun: ['Sun', 'le Soleil', '太陽', 'الشمس', 'el Sol', 'o Sol', '太阳', 'Солнце'],
  moon: ['Moon', 'la Lune', '月', 'القمر', 'la Luna', 'a Lua', '月亮', 'Луна'],
  star: ['Star', 'les Étoiles', '星', 'النجوم', 'las Estrellas', 'as Estrelas', '星辰', 'Звёзды'],
  rice: ['Rice', 'le Riz', '米', 'الأرز', 'el Arroz', 'o Arroz', '稻米', 'Рис'],
  maize: ['Maize', 'le Maïs', '玉蜀黍', 'الذرة', 'el Maíz', 'o Milho', '玉米', 'Маис'],
  cactus: ['Cactus', 'les Cactus', '仙人掌', 'الصبار', 'los Nopales', 'os Cactos', '仙人掌', 'Кактусы'],
  hill: ['Hill', 'la Colline', '丘', 'التل', 'la Colina', 'a Colina', '山丘', 'Холм'],
  lake: ['Lake', 'le Lac', '湖', 'البحيرة', 'la Laguna', 'a Lagoa', '湖', 'Озеро'],
  forest: ['Forest', 'la Forêt', '森', 'الغابة', 'el Bosque', 'a Mata', '森林', 'Лес'],
  meadow: ['Meadow', 'le Pré', '草原', 'المرج', 'la Pradera', 'o Prado', '草地', 'Луг'],
  treasury: ['Treasury', 'le Trésor', '宝蔵', 'الخزانة', 'el Tesoro', 'o Tesouro', '宝库', 'Казна'],
  library: ['Library', 'la Bibliothèque', '文庫', 'المكتبة', 'la Biblioteca', 'a Biblioteca', '藏书楼', 'Библиотека'],
  temple: ['Temple', 'le Temple', '寺', 'المعبد', 'el Templo', 'o Templo', '寺庙', 'Храм'],
  palace: ['Palace', 'le Palais', '宮殿', 'القصر', 'el Palacio', 'o Palácio', '宫殿', 'Дворец'],
  monastery: ['Monastery', 'le Monastère', '僧院', 'الدير', 'el Convento', 'o Convento', '寺院', 'Монастырь'],
  iron: ['Iron', 'le Fer', '鉄', 'الحديد', 'el Hierro', 'o Ferro', '铁', 'Железо'],
  ash: ['Ash', 'la Cendre', '灰', 'الرماد', 'la Ceniza', 'a Cinza', '灰烬', 'Пепел'],
  crystal: ['Crystal', 'le Cristal', '水晶', 'البلور', 'el Cristal', 'o Cristal', '水晶', 'Кристалл'],
  hammer: ['Hammer', 'le Marteau', '槌', 'المطرقة', 'el Martillo', 'o Martelo', '铁锤', 'Молот'],
  shield: ['Shield', 'le Bouclier', '盾', 'الترس', 'el Escudo', 'o Escudo', '盾', 'Щит'],
  bone: ['Bone', "l'Os", '骨', 'العظم', 'el Hueso', 'o Osso', '骨', 'Кость'],
  spider: ['Spider', "l'Araignée", '蜘蛛', 'العنكبوت', 'la Araña', 'a Aranha', '蜘蛛', 'Паук'],
  mushroom: ['Mushroom', 'les Champignons', '茸', 'الفطر', 'los Hongos', 'os Cogumelos', '蘑菇', 'Грибы'],
  shadow: ['Shadow', "l'Ombre", '影', 'الظل', 'la Sombra', 'a Sombra', '暗影', 'Тень'],
  pearl: ['Pearl', 'la Perle', '真珠', 'اللؤلؤ', 'la Perla', 'a Pérola', '珍珠', 'Жемчужина'],
  coral: ['Coral', 'le Corail', '珊瑚', 'المرجان', 'el Coral', 'o Coral', '珊瑚', 'Коралл'],
  shell: ['Shell', 'les Coquillages', '貝', 'الصدف', 'las Conchas', 'as Conchas', '贝壳', 'Раковина'],
  wave: ['Wave', 'les Vagues', '波', 'الموج', 'las Olas', 'as Ondas', '波浪', 'Волна'],
  rust: ['Rust', 'la Rouille', '錆', 'الصدأ', 'el Óxido', 'a Ferrugem', '铁锈', 'Ржавчина'],
  neon: ['Neon', 'le Néon', 'ネオン', 'النيون', 'el Neón', 'o Néon', '霓虹', 'Неон'],
  antenna: ['Antenna', "l'Antenne", 'アンテナ', 'الهوائي', 'la Antena', 'a Antena', '天线', 'Антенна'],
  reactor: ['Reactor', 'le Réacteur', '反応炉', 'المفاعل', 'el Reactor', 'o Reator', '反应堆', 'Реактор'],
  station: ['Station', 'la Gare', '駅', 'المحطة', 'la Estación', 'a Estação', '车站', 'Вокзал'],
  park: ['Park', 'le Parc', '公園', 'الحديقة', 'el Parque', 'o Parque', '公园', 'Парк'],
  'street-upper': ['Upper Street', 'Rue Haute', '上通り', 'الشارع العلوي', 'Calle Alta', 'Rua Alta', '上街', 'Верхняя улица'],
  'street-lower': ['Lower Street', 'Rue Basse', '下通り', 'الشارع السفلي', 'Calle Baja', 'Rua Baixa', '下街', 'Нижняя улица'],
  'street-new': ['New Street', 'Rue Neuve', '新通り', 'الشارع الجديد', 'Calle Nueva', 'Rua Nova', '新街', 'Новая улица'],
  'street-old': ['Old Street', 'Vieille Rue', '古通り', 'الشارع القديم', 'Calle Vieja', 'Rua Velha', '老街', 'Старая улица'],
  'street-long': ['Long Street', 'Rue Longue', '長通り', 'الشارع الطويل', 'Calle Larga', 'Rua Comprida', '长街', 'Длинная улица'],
  'street-narrow': ['Narrow Street', 'Rue Étroite', '細小路', 'الشارع الضيق', 'Calle Angosta', 'Rua Estreita', '窄街', 'Узкая улица'],
  'street-crooked': ['Crooked Street', 'Rue Tortueuse', '曲がり小路', 'الشارع الملتوي', 'Calle Torcida', 'Rua Torta', '弯街', 'Кривая улица'],
  'street-broad': ['Broad Street', 'Rue Large', '広小路', 'الشارع الواسع', 'Calle Ancha', 'Rua Larga', '宽街', 'Широкая улица'],
  'quarter-new': ['New Quarter', 'Quartier Neuf', '新町', 'الحي الجديد', 'Barrio Nuevo', 'Bairro Novo', '新区', 'Новый квартал'],
  'quarter-upper': ['Upper Quarter', 'Quartier Haut', '上町', 'الحي العلوي', 'Barrio Alto', 'Bairro Alto', '上城', 'Верхний квартал'],
  'quarter-lower': ['Lower Quarter', 'Quartier Bas', '下町', 'الحي السفلي', 'Barrio Bajo', 'Bairro Baixo', '下城', 'Нижний квартал'],
};
export function conceptText(concept: string, language: NameDisplayLanguage): string {
  const row = rows[concept];
  return (row && communityText(language, 'names', 'rows', concept)) ?? row?.[LANGUAGES.indexOf(language)] ?? row?.[0] ?? concept;
}
export function descriptiveText(meaning: NameMeaning | undefined, language: NameDisplayLanguage): string | undefined {
  return meaning && (meaning.concept === 'old-town' || /^(street|square|quarter)-/.test(meaning.concept)) ? conceptText(meaning.concept, language) : undefined;
}

const roleRows: Record<string, string[]> = {
  castle: ['Castle', 'Château', '城', 'قلعة', 'Castillo', 'Castelo', '城堡', 'Замок'],
  gate: ['Gate', 'Porte', '門', 'بوابة', 'Puerta', 'Porta', '门', 'Ворота'],
  fort: ['Fort', 'Fort', '砦', 'حصن', 'Fuerte', 'Forte', '堡垒', 'Форт'],
  river: ['River', 'Rivière', '川', 'نهر', 'Río', 'Rio', '河', 'Река'],
  major: ['River', 'Fleuve', '大河', 'نهر', 'Río', 'Rio', '大河', 'Река'],
  brook: ['Brook', 'Ruisseau', '小川', 'جدول', 'Arroyo', 'Riacho', '溪', 'Ручей'],
  stream: ['Stream', 'Ruisseau', '小川', 'جدول', 'Arroyo', 'Riacho', '溪流', 'Ручей'],
  building: ['Building', 'Bâtiment', '建物', 'مبنى', 'Edificio', 'Edifício', '建筑', 'Здание'],
  house: ['House', 'Maison', '家', 'منزل', 'Casa', 'Casa', '住宅', 'Дом'],
  palace: ['Palace', 'Palais', '宮殿', 'قصر', 'Palacio', 'Palácio', '宫殿', 'Дворец'],
  kasbah: ['Kasbah', 'Kasbah', 'カスバ', 'قصبة', 'Alcazaba', 'Casbá', '卡斯巴', 'Касба'],
  keep: ['Keep', 'Donjon', '天守', 'برج القلعة', 'Torre del homenaje', 'Torre de menagem', '主堡', 'Донжон'],
  market: ['Market', 'Marché', '市場', 'سوق', 'Mercado', 'Mercado', '市场', 'Рынок'],
  workshop: ['Workshop', 'Atelier', '工房', 'ورشة', 'Taller', 'Oficina', '作坊', 'Мастерская'],
  inn: ['Inn', 'Auberge', '宿屋', 'نزل', 'Posada', 'Estalagem', '旅店', 'Постоялый двор'],
  warehouse: ['Warehouse', 'Entrepôt', '倉庫', 'مستودع', 'Almacén', 'Armazém', '仓库', 'Склад'],
  hall: ['Hall', 'Halle', '会館', 'قاعة', 'Sala', 'Salão', '会堂', 'Зал'],
  mosque: ['Mosque', 'Mosquée', 'モスク', 'مسجد', 'Mezquita', 'Mesquita', '清真寺', 'Мечеть'],
  temple: ['Temple', 'Temple', '寺院', 'معبد', 'Templo', 'Templo', '寺庙', 'Храм'],
  church: ['Church', 'Église', '教会', 'كنيسة', 'Iglesia', 'Igreja', '教堂', 'Церковь'],
  cathedral: ['Cathedral', 'Cathédrale', '大聖堂', 'كاتدرائية', 'Catedral', 'Catedral', '大教堂', 'Собор'],
  monastery: ['Monastery', 'Monastère', '修道院', 'دير', 'Monasterio', 'Mosteiro', '修道院', 'Монастырь'],
  shrine: ['Shrine', 'Sanctuaire', '聖所', 'مزار', 'Santuario', 'Santuário', '圣所', 'Святилище'],
  tower: ['Tower', 'Tour', '塔', 'برج', 'Torre', 'Torre', '塔', 'Башня'],
  cavern: ['Cavern', 'Caverne', '洞窟', 'كهف', 'Caverna', 'Caverna', '洞穴', 'Пещера'],
  lavaTube: ['Lava Tube', 'Tube de lave', '溶岩洞', 'أنبوب الحمم', 'Tubo de lava', 'Tubo de lava', '熔岩管', 'Лавовая труба'],
  riverPassage: ['Passage', 'Passage', '水路洞', 'ممر', 'Paso', 'Passagem', '水道', 'Проход'],
  tunnel: ['Tunnel', 'Tunnel', 'トンネル', 'نفق', 'Túnel', 'Túnel', '隧道', 'Туннель'],
  lane: ['Lane', 'Ruelle', '小路', 'زقاق', 'Callejón', 'Viela', '巷', 'Переулок'],
  alley: ['Alley', 'Passage', '路地', 'ممر', 'Pasaje', 'Beco', '胡同', 'Проход'],
  avenue: ['Avenue', 'Avenue', '大路', 'جادة', 'Avenida', 'Avenida', '大道', 'Проспект'],
  boulevard: ['Boulevard', 'Boulevard', '並木道', 'بولفار', 'Bulevar', 'Bulevar', '林荫道', 'Бульвар'],
  steps: ['Steps', 'Montée', '坂', 'عقبة', 'Cuesta', 'Ladeira', '坡', 'Подъём'],
  path: ['Path', 'Sentier', '道', 'درب', 'Sendero', 'Trilha', '小径', 'Тропа'],
  gallery: ['Gallery', 'Galerie', '回廊', 'رواق', 'Galería', 'Galeria', '长廊', 'Галерея'],
  bazaar: ['Bazaar', 'Bazar', '市場', 'سوق', 'Bazar', 'Bazar', '集市', 'Базар'],
  suburb: ['Suburb', 'Faubourg', '郊外', 'ضاحية', 'Arrabal', 'Arrabalde', '关厢', 'Предместье'],
  sector: ['Sector', 'Secteur', 'セクター', 'القطاع', 'Sector', 'Setor', '区', 'Сектор'],
  level: ['Level', 'Niveau', 'レベル', 'المستوى', 'Nivel', 'Nível', '层', 'Уровень'],
  block: ['Block', 'Bloc', 'ブロック', 'المجمع', 'Bloque', 'Bloco', '街区', 'Блок'],
  line: ['Line', 'Ligne', 'ライン', 'الخط', 'Línea', 'Linha', '线', 'Линия'],
  corridor: ['Corridor', 'Corridor', '通廊', 'الرواق', 'Corredor', 'Corredor', '走廊', 'Коридор'],
  dome: ['Dome', 'Dôme', 'ドーム', 'القبة', 'Domo', 'Domo', '穹顶', 'Купол'],
  channel: ['Channel', 'Chenal', '水路', 'قناة', 'Canal', 'Canal', '水道', 'Канал'],
};
/** Translated generic of a finer kind of way or quarter. */
export const nounText = (noun: string, language: NameDisplayLanguage): string | undefined => communityText(language, 'names', 'roleRows', noun) ?? roleRows[noun]?.[LANGUAGES.indexOf(language)] ?? roleRows[noun]?.[0];
/** English ordinal: 1st, 42nd, 113th. */
export const ordinal = (n: string): string => n + (/1[123]$/.test(n) ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<string, string>)[n.at(-1)!] ?? 'th'));
/** "42nd Street" for a numbered way, "Sector 7" for a serial code. */
export function numberedText(term: string, meaning: NameMeaning, language: NameDisplayLanguage): string {
  const n = meaning.qualifier!;
  if (language === 'zh') return meaning.concept === 'number' ? `第${n}${term}` : n + term;
  if (meaning.concept === 'number') {
    if (language === 'en') return `${ordinal(n)} ${term}`;
    if (language === 'fr') return `${n}${n === '1' ? 're' : 'e'} ${term}`;
    if (language === 'de') return `${n}. ${term}`;
    if (language === 'ja') return `${n}番${term}`;
    if (language === 'ko') return `${n}번 ${term}`;
  }
  return `${term} ${n}`;
}
export function roleNoun(role: string): string {
  if (/^water\.(major|river|stream|brook)$/.test(role)) return role.slice(6);
  if (role === 'terrain.cavern') return 'cavern';
  if (role === 'terrain.tunnel.lava-tube') return 'lavaTube';
  if (role === 'terrain.tunnel.river-passage') return 'riverPassage';
  if (role === 'terrain.tunnel.dug') return 'tunnel';
  if (/kasbah/.test(role)) return 'kasbah';
  if (/palace|kancha/.test(role)) return 'palace';
  if (/keep/.test(role)) return 'keep';
  if (/castle/.test(role)) return 'castle';
  if (/fort/.test(role)) return 'fort';
  if (/gate/.test(role)) return 'gate';
  if (/tower/.test(role)) return 'tower';
  if (/defence/.test(role)) return 'fort';
  if (/mosque|masjid|madrasa/.test(role)) return 'mosque';
  if (/cathedral/.test(role)) return 'cathedral';
  if (/monastery|abbey/.test(role)) return 'monastery';
  if (/temple|huaca|kiva|hof|ushnu|capitolium/.test(role)) return 'temple';
  if (/church|parish|minster/.test(role)) return 'church';
  if (/worship|shrine/.test(role)) return 'shrine';
  if (/market|bazaar|souk|macellum|tianguis/.test(role)) return 'market';
  if (/inn|caravanserai|funduq|dharamshala/.test(role)) return 'inn';
  if (/storage|warehouse|granary/.test(role)) return 'warehouse';
  if (/craft|workshop/.test(role)) return 'workshop';
  if (/civic/.test(role)) return 'hall';
  if (/dwelling|domestic/.test(role)) return 'house';
  return 'building';
}
export function roleText(role: string, language: NameDisplayLanguage): string | undefined {
  const noun = roleNoun(role),
    row = roleRows[noun];
  return (row && communityText(language, 'names', 'roleRows', noun)) ?? row?.[LANGUAGES.indexOf(language)] ?? row?.[0];
}
