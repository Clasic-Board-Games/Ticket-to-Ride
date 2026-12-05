import type { MapData, MapId } from '../types.js';
import { europe } from './europe.js';
import { haunted } from './haunted.js';
import { little } from './little.js';
import { usa } from './usa.js';
import { world } from './world.js';

export const MAPS: Record<MapId, MapData> = { usa, europe, world, little, haunted };
