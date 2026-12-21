// Flags for the app's languages. Listed one by one so the bundle carries only these,
// not every flag in res/flags-png-hd.
const FLAGS = {
  GB: require('../res/flags-png-hd/GB.png'),
  FR: require('../res/flags-png-hd/FR.png'),
  CN: require('../res/flags-png-hd/CN.png'),
  TW: require('../res/flags-png-hd/TW.png'),
  JP: require('../res/flags-png-hd/JP.png'),
  KR: require('../res/flags-png-hd/KR.png'),
};

export const getFlagImage = iso => FLAGS[iso] ?? null;
