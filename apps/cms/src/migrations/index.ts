import * as migration_20261110_004754_initial from './20261110_004754_initial';
import * as migration_20261125_120000_about from './20261125_120000_about';
import * as migration_20261224_120000_free_shipping from './20261224_120000_free_shipping';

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
  {
    up: migration_20261224_120000_free_shipping.up,
    down: migration_20261224_120000_free_shipping.down,
    name: '20261224_120000_free_shipping'
  },
];
