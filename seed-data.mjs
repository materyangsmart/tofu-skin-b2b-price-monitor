import { drizzle } from "drizzle-orm/mysql2";
import { cities, channels } from "./drizzle/schema.ts";

const db = drizzle(process.env.DATABASE_URL);

// 插入江浙沪8个核心城市
const cityData = [
  { name: "上海", province: "上海市" },
  { name: "杭州", province: "浙江省" },
  { name: "南京", province: "江苏省" },
  { name: "苏州", province: "江苏省" },
  { name: "宁波", province: "浙江省" },
  { name: "无锡", province: "江苏省" },
  { name: "常州", province: "江苏省" },
  { name: "嘉兴", province: "浙江省" },
];

// 插入渠道数据
const channelData = [
  { name: "京东", tier: "1", apiEnabled: true, crawlerEnabled: false },
  { name: "1688", tier: "1", apiEnabled: true, crawlerEnabled: false },
  { name: "淘宝", tier: "1", apiEnabled: false, crawlerEnabled: true },
  { name: "拼多多", tier: "2", apiEnabled: false, crawlerEnabled: true },
  { name: "抖音", tier: "3", apiEnabled: false, crawlerEnabled: false },
  { name: "美团", tier: "3", apiEnabled: false, crawlerEnabled: false },
  { name: "盒马", tier: "3", apiEnabled: false, crawlerEnabled: false },
  { name: "叮咚", tier: "3", apiEnabled: false, crawlerEnabled: false },
];

async function seed() {
  console.log("Seeding cities...");
  for (const city of cityData) {
    await db.insert(cities).values(city).onDuplicateKeyUpdate({ set: city });
  }
  console.log("✓ Cities seeded");

  console.log("Seeding channels...");
  for (const channel of channelData) {
    await db.insert(channels).values(channel).onDuplicateKeyUpdate({ set: channel });
  }
  console.log("✓ Channels seeded");

  console.log("Seed completed!");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
