import * as migration_20261110_004754_initial from './20261110_004754_initial';
import * as migration_20261125_120000_about from './20261125_120000_about';

export const migrations = [
  {
    up: migration_20261110_004754_initial.up,
    down: migration_20261110_004754_initial.down,
    name: '20261110_004754_initial'
  },
  {
    up: migration_20261125_120000_about.up,
    down: migration_20261125_120000_about.down,
    name: '20261125_120000_about'
  },
];
