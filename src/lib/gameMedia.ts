export interface GameArtworkMeta {
  src: string;
  alt: string;
  subject: string;
  fallbackTitle: string;
}

export const HERO_EDU_GAMES_IMAGE = '/src/assets/images/hero_edu_games_arcade_1797445409983.jpg';
export const EDU_GAME_WORD_ART = '/src/assets/images/edu_game_word_lab_1797445411029.jpg';
export const EDU_GAME_LOGIC_ART = '/src/assets/images/edu_game_logic_lock_1797445414442.jpg';

export function getGameArtwork(task: { id?: string; title?: string; category_slug?: string }): GameArtworkMeta {
  const key = `${task.id || ''} ${task.title || ''} ${task.category_slug || ''}`.toLowerCase();

  if (key.includes('math') || key.includes('arithmetic') || key.includes('calculation') || task.id === 'task_demo_01') {
    return {
      src: '/src/assets/images/edu_game_math_sprint_1797445410880.jpg',
      alt: 'Mental Math & Arithmetic Mastery educational game artwork',
      subject: 'Mathematics · Mental Arithmetic',
      fallbackTitle: 'Mental Math & Arithmetic Mastery',
    };
  }

  if (key.includes('memory') || key.includes('grid') || key.includes('coordinate') || task.id === 'task_demo_02') {
    return {
      src: '/src/assets/images/edu_game_memory_grid_1797445412553.jpg',
      alt: 'Spatial Memory & Coordinate Grid educational game artwork',
      subject: 'Cognitive Science · Spatial Recall',
      fallbackTitle: 'Spatial Memory & Coordinate Grid',
    };
  }

  if (key.includes('word') || key.includes('vocab') || key.includes('spelling') || key.includes('unscramble') || task.id === 'task_demo_04') {
    return {
      src: '/src/assets/images/edu_game_word_lab_1797445411029.jpg',
      alt: 'Academic Vocabulary & Spelling Lab educational game artwork',
      subject: 'Language & Literacy · Academic Vocabulary',
      fallbackTitle: 'Academic Vocabulary & Spelling Lab',
    };
  }

  if (key.includes('logic') || key.includes('sequence') || key.includes('fibonacci') || key.includes('lock') || task.id === 'task_demo_05') {
    return {
      src: '/src/assets/images/edu_game_logic_lock_1797445414442.jpg',
      alt: 'Number Sequence & Pattern Logic educational game artwork',
      subject: 'Applied Logic · Number Patterns',
      fallbackTitle: 'Number Sequence & Logic Lab',
    };
  }

  if (key.includes('stem') || key.includes('science') || key.includes('trivia') || key.includes('reflex') || task.id === 'task_demo_03') {
    return {
      src: '/src/assets/images/edu_game_stem_arena_1797445411281.jpg',
      alt: 'STEM & World Knowledge Arena educational game artwork',
      subject: 'STEM & Geography · Rapid Recall',
      fallbackTitle: 'STEM & World Knowledge Arena',
    };
  }

  return {
    src: HERO_EDU_GAMES_IMAGE,
    alt: 'Educational skill game challenge illustration',
    subject: 'Educational Challenge',
    fallbackTitle: task.title || 'Educational Skill Challenge',
  };
}
