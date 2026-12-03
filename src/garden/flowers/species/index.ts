import { FlowerSpeciesDefinition, FlowerSpeciesId } from '../types';
import { ROSE_SPECIES } from './rose';
import { TULIP_SPECIES } from './tulip';
import { LAVENDER_SPECIES } from './lavender';
import { LILY_SPECIES } from './lily';
import { DAISY_SPECIES } from './daisy';
import { SUNFLOWER_SPECIES } from './sunflower';
import { BLUEBELL_SPECIES } from './bluebell';

export const FLOWER_SPECIES: Record<FlowerSpeciesId, FlowerSpeciesDefinition> = {
  rose: ROSE_SPECIES,
  tulip: TULIP_SPECIES,
  lavender: LAVENDER_SPECIES,
  lily: LILY_SPECIES,
  daisy: DAISY_SPECIES,
  sunflower: SUNFLOWER_SPECIES,
  bluebell: BLUEBELL_SPECIES,
};

export const ALL_SPECIES_IDS: FlowerSpeciesId[] = [
  'rose',
  'tulip',
  'lavender',
  'lily',
  'daisy',
  'sunflower',
  'bluebell',
];
