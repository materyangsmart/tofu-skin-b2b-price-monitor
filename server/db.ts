import { eq, and, gte, lte, desc, sql, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { 
  InsertUser, users, 
  skus, InsertSku, Sku,
  cities, InsertCity, City,
  channels, InsertChannel, Channel,
  priceRecords, InsertPriceRecord, PriceRecord,
  collectionTasks, InsertCollectionTask, CollectionTask,
  alertRules, InsertAlertRule, AlertRule,
  alertLogs, InsertAlertLog, AlertLog,
  regionScores, InsertRegionScore, RegionScore
} from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ========== User Management ==========
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (user.openId === ENV.ownerOpenId) {
      values.role = 'admin';
      updateSet.role = 'admin';
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// ========== SKU Management ==========
export async function getAllSkus(): Promise<Sku[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(skus).orderBy(desc(skus.createdAt));
}

export async function getSkuById(id: number): Promise<Sku | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(skus).where(eq(skus.id, id)).limit(1);
  return result[0];
}

export async function createSku(sku: InsertSku): Promise<Sku> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(skus).values(sku);
  const created = await getSkuById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create SKU");
  return created;
}

export async function updateSku(id: number, sku: Partial<InsertSku>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(skus).set(sku).where(eq(skus.id, id));
}

export async function deleteSku(id: number): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(skus).where(eq(skus.id, id));
}

// ========== City Management ==========
export async function getAllCities(): Promise<City[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(cities).orderBy(cities.name);
}

export async function getCityById(id: number): Promise<City | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(cities).where(eq(cities.id, id)).limit(1);
  return result[0];
}

export async function createCity(city: InsertCity): Promise<City> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(cities).values(city);
  const created = await getCityById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create city");
  return created;
}

// ========== Channel Management ==========
export async function getAllChannels(): Promise<Channel[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(channels).orderBy(channels.tier, channels.name);
}

export async function getChannelById(id: number): Promise<Channel | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(channels).where(eq(channels.id, id)).limit(1);
  return result[0];
}

export async function createChannel(channel: InsertChannel): Promise<Channel> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(channels).values(channel);
  const created = await getChannelById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create channel");
  return created;
}

// ========== Price Records ==========
export async function createPriceRecord(record: InsertPriceRecord): Promise<PriceRecord> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(priceRecords).values(record);
  const created = await getPriceRecordById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create price record");
  return created;
}

export async function getPriceRecordById(id: number): Promise<PriceRecord | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(priceRecords).where(eq(priceRecords.id, id)).limit(1);
  return result[0];
}

export async function getPriceRecordsByFilters(filters: {
  channelId?: number;
  cityId?: number;
  skuId?: number;
  startDate?: Date;
  endDate?: Date;
  limit?: number;
}): Promise<PriceRecord[]> {
  const db = await getDb();
  if (!db) return [];

  let query = db.select().from(priceRecords);
  const conditions = [];

  if (filters.channelId) conditions.push(eq(priceRecords.channelId, filters.channelId));
  if (filters.cityId) conditions.push(eq(priceRecords.cityId, filters.cityId));
  if (filters.skuId) conditions.push(eq(priceRecords.skuId, filters.skuId));
  if (filters.startDate) conditions.push(gte(priceRecords.collectedAt, filters.startDate));
  if (filters.endDate) conditions.push(lte(priceRecords.collectedAt, filters.endDate));

  if (conditions.length > 0) {
    query = query.where(and(...conditions)) as any;
  }

  query = query.orderBy(desc(priceRecords.collectedAt)) as any;

  if (filters.limit) {
    query = query.limit(filters.limit) as any;
  }

  return query;
}

// ========== Collection Tasks ==========
export async function getAllCollectionTasks(): Promise<CollectionTask[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(collectionTasks).orderBy(desc(collectionTasks.createdAt));
}

export async function getCollectionTaskById(id: number): Promise<CollectionTask | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(collectionTasks).where(eq(collectionTasks.id, id)).limit(1);
  return result[0];
}

export async function createCollectionTask(task: InsertCollectionTask): Promise<CollectionTask> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(collectionTasks).values(task);
  const created = await getCollectionTaskById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create collection task");
  return created;
}

export async function updateCollectionTask(id: number, task: Partial<InsertCollectionTask>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(collectionTasks).set(task).where(eq(collectionTasks.id, id));
}

// ========== Alert Rules ==========
export async function getAllAlertRules(): Promise<AlertRule[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alertRules).orderBy(desc(alertRules.createdAt));
}

export async function getAlertRuleById(id: number): Promise<AlertRule | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
  return result[0];
}

export async function createAlertRule(rule: InsertAlertRule): Promise<AlertRule> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(alertRules).values(rule);
  const created = await getAlertRuleById(Number(result[0].insertId));
  if (!created) throw new Error("Failed to create alert rule");
  return created;
}

export async function updateAlertRule(id: number, rule: Partial<InsertAlertRule>): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(alertRules).set(rule).where(eq(alertRules.id, id));
}

// ========== Alert Logs ==========
export async function createAlertLog(log: InsertAlertLog): Promise<AlertLog> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(alertLogs).values(log);
  const insertId = Number(result[0].insertId);
  const created = await db.select().from(alertLogs).where(eq(alertLogs.id, insertId)).limit(1);
  return created[0]!;
}

export async function getAlertLogs(limit: number = 100): Promise<AlertLog[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(alertLogs).orderBy(desc(alertLogs.createdAt)).limit(limit);
}

// ========== Region Scores ==========
export async function getAllRegionScores(): Promise<RegionScore[]> {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(regionScores).orderBy(desc(regionScores.totalScore));
}

export async function getRegionScoreByCityId(cityId: number): Promise<RegionScore | undefined> {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(regionScores).where(eq(regionScores.cityId, cityId)).limit(1);
  return result[0];
}

export async function upsertRegionScore(score: InsertRegionScore): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  
  await db.insert(regionScores).values(score).onDuplicateKeyUpdate({
    set: {
      salesScore: score.salesScore,
      competitionScore: score.competitionScore,
      priceScore: score.priceScore,
      totalScore: score.totalScore,
      recommendation: score.recommendation,
      calculatedAt: new Date(),
    },
  });
}

// ========== Analytics Queries ==========

/**
 * 获取指定SKU在不同渠道的价格统计（P10, P50, P90）
 */
export async function getPriceStatsBySkuAndChannel(skuId: number, cityIds: number[], days: number = 30) {
  const db = await getDb();
  if (!db) return [];

  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const records = await db
    .select()
    .from(priceRecords)
    .where(
      and(
        eq(priceRecords.skuId, skuId),
        inArray(priceRecords.cityId, cityIds),
        gte(priceRecords.collectedAt, startDate)
      )
    )
    .orderBy(priceRecords.collectedAt);

  return records;
}

/**
 * 获取城市对比数据（平均价格、价格波动系数、销量代理指标、渠道覆盖率）
 */
export async function getCityComparisonData(skuId: number) {
  const db = await getDb();
  if (!db) return [];

  const result = await db
    .select({
      cityId: priceRecords.cityId,
      avgPrice: sql<number>`AVG(${priceRecords.pricePerKg})`,
      stdDev: sql<number>`STDDEV(${priceRecords.pricePerKg})`,
      avgSalesProxy: sql<number>`AVG(${priceRecords.salesProxy})`,
      channelCount: sql<number>`COUNT(DISTINCT ${priceRecords.channelId})`,
    })
    .from(priceRecords)
    .where(eq(priceRecords.skuId, skuId))
    .groupBy(priceRecords.cityId);

  return result;
}
