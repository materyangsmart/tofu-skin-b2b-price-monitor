import { readFile } from 'fs/promises';
import { join } from 'path';

const DATA_DIR = join(process.cwd(), 'data', 'aggregated');

export interface PriceBand {
  skuId: number;
  cityId: number;
  channelId: number;
  sampleCount: number;
  p10: number;
  p50: number;
  p90: number;
  min: number;
  max: number;
  avg: number;
}

export interface PriceTrend {
  skuId: number;
  cityId: number;
  date: string;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
  sampleCount: number;
}

export interface CityComparison {
  skuId: number;
  cityId: number;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
  priceRange: number;
  sampleCount: number;
  avgSalesProxy: number;
  channelCoverage: number;
}

export interface RegionScore {
  cityId: number;
  salesScore: number;
  competitionScore: number;
  priceLevelScore: number;
  priceStabilityScore: number;
  totalScore: number;
  priority: string;
  recommendation: string;
  warning: string | null;
  sampleSize: number;
  channelCount: number;
  coverageDays: number;
  avgPrice: number | null;
  priceCV: number | null;
}

/**
 * 读取价格分位数数据
 */
export async function getPriceBands(): Promise<PriceBand[]> {
  try {
    const filePath = join(DATA_DIR, 'price_bands.json');
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('[Aggregation] Failed to read price_bands.json:', error);
    return [];
  }
}

/**
 * 读取价格趋势数据
 */
export async function getPriceTrends(): Promise<PriceTrend[]> {
  try {
    const filePath = join(DATA_DIR, 'price_trend_30d.json');
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('[Aggregation] Failed to read price_trend_30d.json:', error);
    return [];
  }
}

/**
 * 读取城市对比数据
 */
export async function getCityComparisons(): Promise<CityComparison[]> {
  try {
    const filePath = join(DATA_DIR, 'city_comparison.json');
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('[Aggregation] Failed to read city_comparison.json:', error);
    return [];
  }
}

/**
 * 读取区域评分数据
 */
export async function getRegionScores(): Promise<RegionScore[]> {
  try {
    const filePath = join(DATA_DIR, 'region_scores_v2.json');
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error('[Aggregation] Failed to read region_scores_v2.json:', error);
    return [];
  }
}

/**
 * 按SKU和城市筛选价格趋势数据
 */
export async function getPriceTrendsBySkuAndCities(
  skuId: number,
  cityIds: number[]
): Promise<Record<string, Array<{ date: string; p10: number; p50: number; p90: number }>>> {
  const trends = await getPriceTrends();
  const bands = await getPriceBands();
  
  // 筛选指定SKU和城市的数据
  const filteredTrends = trends.filter(t => 
    t.skuId === skuId && (cityIds.length === 0 || cityIds.includes(t.cityId))
  );
  
  const filteredBands = bands.filter(b => 
    b.skuId === skuId && (cityIds.length === 0 || cityIds.includes(b.cityId))
  );
  
  // 按渠道分组
  const result: Record<string, Array<{ date: string; p10: number; p50: number; p90: number }>> = {};
  
  // 从price_bands获取P10/P50/P90（按渠道分组）
  filteredBands.forEach(band => {
    const channelKey = `channel_${band.channelId}`;
    if (!result[channelKey]) {
      result[channelKey] = [];
    }
    
    // 为每个日期创建数据点（使用当前日期作为示例）
    const today = new Date().toISOString().split('T')[0];
    result[channelKey].push({
      date: today,
      p10: band.p10,
      p50: band.p50,
      p90: band.p90,
    });
  });
  
  return result;
}

/**
 * 按SKU获取城市对比数据
 */
export async function getCityComparisonBySku(skuId: number): Promise<CityComparison[]> {
  const comparisons = await getCityComparisons();
  return comparisons.filter(c => c.skuId === skuId);
}
