import type { ItemRarity } from '../types/pob';

export function formatDps(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toLocaleString('ru-RU');
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('ru-RU');
}

const SLOT_RU: Record<string, string> = {
  'Weapon 1': 'Оружие 1',
  'Weapon 2': 'Оружие 2 / Щит / Колчан',
  Helmet: 'Шлем',
  'Body Armour': 'Нагрудник',
  Gloves: 'Перчатки',
  Boots: 'Ботинки',
  Amulet: 'Амулет',
  'Ring 1': 'Кольцо 1',
  'Ring 2': 'Кольцо 2',
  Belt: 'Пояс',
  'Flask 1': 'Фласка 1',
  'Flask 2': 'Фласка 2',
  'Flask 3': 'Фласка 3',
  'Flask 4': 'Фласка 4',
  'Flask 5': 'Фласка 5',
  Jewel: 'Джевел / Кластер',
};

export function translateSlot(slot: string): string {
  return SLOT_RU[slot] || slot;
}

export function getRarityColor(rarity: ItemRarity): {
  title: string;
  accent: string;
  headerBg: string;
} {
  switch (rarity) {
    case 'UNIQUE':
    case 'RELIC':
      return {
        title: 'text-[#DF8339]',
        accent: 'border-[#73411C]/70',
        headerBg: 'bg-[#21150E]',
      };
    case 'RARE':
      return {
        title: 'text-[#E3CD7A]',
        accent: 'border-[#61552B]/70',
        headerBg: 'bg-[#1D1B12]',
      };
    case 'MAGIC':
      return {
        title: 'text-[#8FA4FF]',
        accent: 'border-[#39457A]/70',
        headerBg: 'bg-[#131726]',
      };
    default:
      return {
        title: 'text-[#D6D3CB]',
        accent: 'border-[#333A48]',
        headerBg: 'bg-[#151922]',
      };
  }
}

export interface SimplePoBItem {
  rarity: ItemRarity;
  name: string;
  baseType: string;
  implicits: string[];
  explicits: string[];
  craftedMods: string[];
  fracturedMods: string[];
  corrupted: boolean;
  rawCopyText: string;
}

export function parsePoBSnippet(rawSnippet: string): SimplePoBItem | null {
  const lines = rawSnippet
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return null;

  let rarity: ItemRarity = 'RARE';
  const headers: string[] = [];
  let implicitsCount = 0;
  let modStart = -1;
  let corrupted = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('Rarity:')) {
      const r = line.replace('Rarity:', '').trim().toUpperCase();
      if (r === 'UNIQUE' || r === 'RARE' || r === 'MAGIC' || r === 'NORMAL' || r === 'RELIC') {
        rarity = r;
      }
      continue;
    }
    if (line.startsWith('Implicits:')) {
      implicitsCount = parseInt(line.replace('Implicits:', '').trim(), 10) || 0;
      modStart = i + 1;
      break;
    }
    if (
      line.startsWith('Item Level:') ||
      line.startsWith('Quality:') ||
      line.startsWith('Sockets:') ||
      line.startsWith('LevelReq:') ||
      line.startsWith('Unique ID:') ||
      line.startsWith('--------')
    ) {
      if (line.startsWith('--------') && headers.length > 0 && modStart === -1) {
        modStart = i + 1;
      }
      continue;
    }
    if (headers.length < 2) {
      headers.push(line);
    } else if (modStart === -1) {
      modStart = i;
      break;
    }
  }

  const implicits: string[] = [];
  const explicits: string[] = [];
  const craftedMods: string[] = [];
  const fracturedMods: string[] = [];

  if (modStart !== -1) {
    let rem = implicitsCount;
    for (let i = modStart; i < lines.length; i++) {
      const line = lines[i];
      if (line === '--------') continue;
      if (line === 'Corrupted') {
        corrupted = true;
        continue;
      }
      const isCrafted = line.includes('{crafted}') || line.includes('(crafted)');
      const isFractured = line.includes('{fractured}') || line.includes('(fractured)');
      const clean = line
        .replace(/\{[^}]*\}/g, '')
        .replace(/\((crafted|fractured|implicit)\)/gi, '')
        .trim();
      if (!clean) continue;

      if (rem > 0) {
        implicits.push(clean);
        rem--;
      } else if (isCrafted) {
        craftedMods.push(clean);
      } else if (isFractured) {
        fracturedMods.push(clean);
      } else {
        explicits.push(clean);
      }
    }
  }

  return {
    rarity,
    name: headers[0] || 'Предмет PoB',
    baseType: headers[1] || '',
    implicits,
    explicits,
    craftedMods,
    fracturedMods,
    corrupted,
    rawCopyText: rawSnippet.trim(),
  };
}
