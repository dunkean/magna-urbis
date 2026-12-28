import { urbanText } from './urbanPanelLocale';

type Words = readonly [string, string, string, string, string];
const labels: Record<string, Words> = {
  '[data-programme="resources"]':['Ressources connues','Known resources','已知资源','Recursos conocidos','Recursos conhecidos'],
  '[data-programme="lore"]':['Choix du lieu','Place choices','地点选择','Opciones del lugar','Escolhas do local'],
  '[data-programme-intent]':['Intention d’implantation','Settlement intent','聚落意图','Intención de asentamiento','Intenção de povoamento'],
  '[data-programme-template]':['Site d’activité','Activity site','活动地点','Sitio de actividad','Local de atividade'],
  '[data-programme="mode"]':['Politique d’admission','Admission policy','接纳策略','Política de admisión','Política de admissão'],
  '[data-programme="period"]':['Filtre d’époque','Period filter','时期筛选','Filtro de época','Filtro de período'],
  '[data-condition-state]':['État demandé','Requested state','请求状态','Estado solicitado','Estado solicitado'],
  '[data-condition-decay-mode]':['Vacance demandée','Requested vacancy','请求的空置率','Vacancia solicitada','Vacância solicitada'],
  '[data-condition-decay]':['Taux de vacance','Vacancy rate','空置率','Tasa de vacancia','Taxa de vacância'],
  '[data-programme-function="agricultural"]':['Espaces communs et stockage rural','Commons and rural storage','公共空间与乡村储存','Espacios comunes y almacenamiento rural','Espaços comuns e armazenamento rural'],
  '[data-programme-function="commerce"]':['Commerce et marchés','Commerce and markets','商业与市场','Comercio y mercados','Comércio e mercados'],
  '[data-programme-function="artisan"]':['Artisanat','Craft','手工业','Artesanía','Artesanato'],
  '[data-programme-function="riverine"]':['Moulins hydrauliques','Water mills','水磨坊','Molinos hidráulicos','Moinhos hidráulicos'],
  '[data-programme-function="port"]':['Activité portuaire','Port activity','港口活动','Actividad portuaria','Atividade portuária'],
  '[data-programme-function="capital"]':['Capitale · équipements institutionnels','Capital · institutional facilities','首都 · 机构设施','Capital · equipamientos institucionales','Capital · instalações institucionais'],
};
const choices: Record<string, Record<string, Words>> = {
  '[data-programme-intent]': {
    settlement:['Agglomération · selon population et culture','Settlement · according to population and culture','聚落 · 根据人口和文化','Asentamiento · según población y cultura','Povoado · conforme população e cultura'],
    'isolated-farm':['Ferme isolée','Isolated farm','孤立农场','Granja aislada','Fazenda isolada'], 'roadside-temple':['Temple de bord de route','Roadside temple','路边寺庙','Templo junto al camino','Templo à beira da estrada'],
    'isolated-shrine':['Sanctuaire isolé','Isolated shrine','孤立神龛','Santuario aislado','Santuário isolado'], 'isolated-mill':['Moulin isolé','Isolated mill','孤立磨坊','Molino aislado','Moinho isolado'],
    'isolated-inn':['Auberge isolée','Isolated inn','孤立客栈','Posada aislada','Estalagem isolada'], 'isolated-tower':['Tour isolée','Isolated tower','孤立塔楼','Torre aislada','Torre isolada'],
    activity:['Site d’activité','Activity site','活动地点','Sitio de actividad','Local de atividade'],
  },
  '[data-programme="mode"]': {
    strict:['Strict · contrôles de sources et d’emprunts','Strict · source and borrowing checks','严格 · 来源与借用检查','Estricto · controles de fuentes y préstamos','Estrito · verificações de fontes e empréstimos'],
    inspired:['Inspiré · adaptations permises par les sources','Inspired · source-permitted adaptations','灵感模式 · 来源允许的改编','Inspirado · adaptaciones permitidas por las fuentes','Inspirado · adaptações permitidas pelas fontes'],
    fantasy:['Fantasy · mélanges déclarés','Fantasy · declared mixes','奇幻 · 声明的混合','Fantasía · mezclas declaradas','Fantasia · misturas declaradas'],
  },
  '[data-programme="period"]': {
    '':['Non précisée · aucun filtre','Unspecified · no filter','未指定 · 无筛选','No especificada · sin filtro','Não especificado · sem filtro'],
    any:['Toutes les époques · code any conservé','All periods · retained code any','所有时期 · 保留代码 any','Todas las épocas · código any conservado','Todos os períodos · código any mantido'],
    A:['Antiquité locale · code A','Local antiquity · code A','当地古代 · 代码 A','Antigüedad local · código A','Antiguidade local · código A'],
    M:['Moyen Âge / équivalent local · code M','Middle Ages / local equivalent · code M','中世纪 / 当地对应时期 · 代码 M','Edad Media / equivalente local · código M','Idade Média / equivalente local · código M'],
  },
  '[data-condition-state]': {
    '@absent':['Non précisé · défaut natif thriving','Unspecified · native default thriving','未指定 · 原生默认 thriving','No especificado · valor nativo thriving','Não especificado · padrão nativo thriving'],
    thriving:['En activité · thriving','Thriving · thriving','繁荣 · thriving','En actividad · thriving','Em atividade · thriving'], declining:['En déclin · declining','Declining · declining','衰退 · declining','En declive · declining','Em declínio · declining'],
    abandoned:['À l’abandon · abandoned','Abandoned · abandoned','废弃 · abandoned','Abandonado · abandoned','Abandonado · abandoned'], ruined:['En ruine · ruined','Ruined · ruined','废墟 · ruined','En ruinas · ruined','Em ruínas · ruined'],
  },
  '[data-condition-decay-mode]': {
    '@absent':['Non précisée · champ omis','Unspecified · field omitted','未指定 · 省略字段','No especificada · campo omitido','Não especificada · campo omitido'],
    null:['Défaut de l’état · null explicite','State default · explicit null','状态默认值 · 显式 null','Valor del estado · null explícito','Padrão do estado · null explícito'],
    value:['Taux explicite · 0 à 1','Explicit rate · 0 to 1','明确比例 · 0 至 1','Tasa explícita · 0 a 1','Taxa explícita · 0 a 1'],
  },
};
export function urbanProgrammeLabel(kind: 'intent' | 'function' | 'policy' | 'period' | 'state', key: string, fallback: string): string {
  const words = kind === 'function' ? labels[`[data-programme-function="${key}"]`] : choices[{
    intent:'[data-programme-intent]', policy:'[data-programme="mode"]', period:'[data-programme="period"]', state:'[data-condition-state]',
  }[kind]]?.[key];
  return words ? urbanText(words) : fallback;
}
