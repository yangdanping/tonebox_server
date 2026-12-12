// The catalog stores English names. Resolve Chinese terms against stable slugs so
// searches work with existing catalogs, including models added to known types.
const types = {
  drive: '过载 驱动',
  delay: '延迟',
  reverb: '混响',
  modulation: '调制',
  fuzz: '法兹 法滋',
  tuner: '调音 校音器',
}
const tags = {
  warm: '温暖',
  bright: '明亮',
  grainy: '颗粒',
  wide: '宽阔',
  slapback: '短回声',
  sustain: '延音',
  wash: '铺底',
  punchy: '有冲击',
}
const models = {
  'earthquaker-dispatch-master': '紧凑的延迟与混响声音 氛围尾音 柔和重复 干净的渐强',
  'boss-bd-2-blues-driver': '触感灵敏 粗粝过载 干净 松弛的节奏破音',
  'boss-rv-6': '紧凑 混响踏板 动态空间音色',
  'electro-harmonix-big-muff-pi': '厚实 延音充足 车库 盯鞋音墙 歌唱性',
  'strymon-blue-sky': '录音室级 精致的空间声部',
  'mxr-carbon-copy': '偏暗的模拟延迟 节奏声部和短回声线条',
  'walrus-julia': '合唱与颤音质感 宽阔干净声部 微晃 动态',
  'walrus-audio-voyager': '温暖 低增益的前级过载 干净音色 厚度与动态',
  'boss-tu-3-chromatic-tuner': '高亮度指针表 缓冲式半音调音器 吉他与贝斯调音模式',
}

export function searchAliases(query: string) {
  const matching = (labels: Record<string, string>) =>
    Object.keys(labels).filter((slug) => labels[slug].includes(query))
  return [matching(types), matching(tags), matching(models)]
}
