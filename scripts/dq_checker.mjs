/**
 * 数据质量检查脚本 (DQ Checker)
 * 
 * 功能：
 * 1. 同名异物识别：千张/豆腐皮/干豆腐/百叶，鲜/偏干必须区分
 * 2. 单位换算缺失检测：originalUnit/originalUnitValue缺失
 * 3. 待标注池机制：将有问题的数据标记为"待人工标注"
 * 4. 生成dq_report_daily：每日数据质量报告
 * 
 * 使用方式：
 * node dq_checker.mjs
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 数据库连接配置
const DB_CONFIG = {
  uri: process.env.DATABASE_URL
};

// 同名异物关键词映射
const PRODUCT_NAME_ALIASES = {
  '千张': ['千张', '豆腐皮', '干豆腐', '百叶'],
  '千张结': ['千张结', '豆腐结', '豆干结']
};

// 形态关键词
const PRODUCT_FORMS = {
  '鲜': ['鲜', '新鲜', '冷鲜'],
  '偏干': ['偏干', '半干', '微干'],
  '油炸干制': ['油炸', '干制', '炸制']
};

/**
 * 解析MySQL连接字符串
 */
function parseMySQLUri(uri) {
  const match = uri.match(/mysql:\/\/([^:]+):([^@]+)@([^:]+):(\d+)\/([^?]+)(\?.*)?/);
  if (!match) throw new Error('Invalid MySQL URI');
  
  return {
    host: match[3],
    port: parseInt(match[4]),
    user: match[1],
    password: match[2],
    database: match[5],
    ssl: { rejectUnauthorized: true }
  };
}

/**
 * 创建数据库连接
 */
async function createConnection() {
  const config = parseMySQLUri(DB_CONFIG.uri);
  return await mysql.createConnection(config);
}

/**
 * 检测同名异物
 * 
 * 规则：
 * 1. 商品名包含多个别名（如同时包含"千张"和"豆腐皮"）
 * 2. 商品名包含多个形态（如同时包含"鲜"和"偏干"）
 * 3. SKU匹配的形态与商品名不一致
 */
function detectSameNameDifferentProduct(record, sku) {
  const issues = [];
  const productName = record.productName.toLowerCase();
  
  // 检查1：是否包含多个别名
  for (const [mainName, aliases] of Object.entries(PRODUCT_NAME_ALIASES)) {
    const matchedAliases = aliases.filter(alias => 
      productName.includes(alias.toLowerCase())
    );
    
    if (matchedAliases.length > 1) {
      issues.push(`商品名包含多个别名: ${matchedAliases.join('、')}`);
    }
  }
  
  // 检查2：是否包含多个形态
  const matchedForms = [];
  for (const [formName, keywords] of Object.entries(PRODUCT_FORMS)) {
    if (keywords.some(kw => productName.includes(kw.toLowerCase()))) {
      matchedForms.push(formName);
    }
  }
  
  if (matchedForms.length > 1) {
    issues.push(`商品名包含多个形态: ${matchedForms.join('、')}`);
  }
  
  // 检查3：SKU形态与商品名不一致
  if (sku && sku.productForm) {
    const skuForm = sku.productForm;
    const formKeywords = PRODUCT_FORMS[skuForm] || [];
    const hasMatchingForm = formKeywords.some(kw => 
      productName.includes(kw.toLowerCase())
    );
    
    if (!hasMatchingForm && matchedForms.length > 0) {
      issues.push(`SKU形态(${skuForm})与商品名形态(${matchedForms.join('、')})不一致`);
    }
  }
  
  return issues;
}

/**
 * 检测单位换算缺失
 */
function detectMissingUnitConversion(record) {
  const issues = [];
  
  if (!record.originalUnit || record.originalUnit.trim() === '') {
    issues.push('缺失原始单位(originalUnit)');
  }
  
  if (!record.originalUnitValue || record.originalUnitValue <= 0) {
    issues.push('缺失或无效的原始单位数值(originalUnitValue)');
  }
  
  if (!record.pricePerKg || record.pricePerKg <= 0) {
    issues.push('缺失或无效的标准化价格(pricePerKg)');
  }
  
  return issues;
}

/**
 * 检查所有价格记录的数据质量
 */
async function checkDataQuality(conn) {
  console.log('📊 检查数据质量...\n');
  
  // 获取所有价格记录及关联的SKU信息
  const [records] = await conn.query(`
    SELECT 
      pr.*,
      s.productType,
      s.productForm,
      s.storageMethod,
      s.packaging,
      s.netWeightG
    FROM priceRecords pr
    LEFT JOIN skus s ON pr.skuId = s.id
    WHERE pr.dqStatus = '可比'
  `);
  
  console.log(`   ✓ 获取 ${records.length} 条可比数据记录\n`);
  
  const issues = {
    sameNameDifferentProduct: [],
    missingUnitConversion: [],
    other: []
  };
  
  let checkedCount = 0;
  let issueCount = 0;
  
  for (const record of records) {
    checkedCount++;
    
    const sku = {
      productType: record.productType,
      productForm: record.productForm,
      storageMethod: record.storageMethod,
      packaging: record.packaging,
      netWeightG: record.netWeightG
    };
    
    // 生成SKU名称用于显示
    const skuName = `${record.productType}-${record.productForm}-${record.packaging}-${record.netWeightG}g`;
    
    // 检测同名异物
    const sameNameIssues = detectSameNameDifferentProduct(record, sku);
    if (sameNameIssues.length > 0) {
      issues.sameNameDifferentProduct.push({
        id: record.id,
        productName: record.productName,
        skuName: skuName,
        issues: sameNameIssues
      });
      issueCount++;
    }
    
    // 检测单位换算缺失
    const unitIssues = detectMissingUnitConversion(record);
    if (unitIssues.length > 0) {
      issues.missingUnitConversion.push({
        id: record.id,
        productName: record.productName,
        issues: unitIssues
      });
      issueCount++;
    }
  }
  
  console.log(`   ✓ 检查完成: ${checkedCount} 条记录`);
  console.log(`   ⚠ 发现问题: ${issueCount} 条记录\n`);
  
  return { issues, checkedCount, issueCount };
}

/**
 * 更新待标注池
 */
async function updatePendingPool(conn, issues) {
  console.log('📝 更新待标注池...\n');
  
  let updatedCount = 0;
  
  // 更新同名异物问题
  for (const item of issues.sameNameDifferentProduct) {
    const reason = item.issues.join('; ');
    await conn.query(`
      UPDATE priceRecords
      SET dqStatus = '待人工标注', dqReason = ?
      WHERE id = ?
    `, [reason, item.id]);
    updatedCount++;
  }
  
  // 更新单位换算缺失问题
  for (const item of issues.missingUnitConversion) {
    const reason = item.issues.join('; ');
    await conn.query(`
      UPDATE priceRecords
      SET dqStatus = '待人工标注', dqReason = ?
      WHERE id = ?
    `, [reason, item.id]);
    updatedCount++;
  }
  
  console.log(`   ✓ 更新 ${updatedCount} 条记录到待标注池\n`);
  
  return updatedCount;
}

/**
 * 生成每日数据质量报告
 */
async function generateDailyReport(conn, checkResult) {
  console.log('📋 生成每日数据质量报告...\n');
  
  // 统计各状态的数据量
  const [stats] = await conn.query(`
    SELECT 
      dqStatus,
      COUNT(*) as count,
      COUNT(*) * 100.0 / (SELECT COUNT(*) FROM priceRecords) as percentage
    FROM priceRecords
    GROUP BY dqStatus
  `);
  
  // 统计top问题原因
  const [topReasons] = await conn.query(`
    SELECT 
      dqReason,
      COUNT(*) as count
    FROM priceRecords
    WHERE dqStatus = '待人工标注' AND dqReason IS NOT NULL
    GROUP BY dqReason
    ORDER BY count DESC
    LIMIT 10
  `);
  
  // 统计疑似脏数据SKU
  const [dirtySKUs] = await conn.query(`
    SELECT 
      CONCAT(s.productType, '-', s.productForm, '-', s.packaging, '-', s.netWeightG, 'g') as skuName,
      COUNT(*) as issueCount,
      COUNT(*) * 100.0 / (
        SELECT COUNT(*) 
        FROM priceRecords pr2 
        WHERE pr2.skuId = pr.skuId
      ) as issueRate
    FROM priceRecords pr
    JOIN skus s ON pr.skuId = s.id
    WHERE pr.dqStatus = '待人工标注'
    GROUP BY pr.skuId, s.productType, s.productForm, s.packaging, s.netWeightG
    HAVING issueRate > 20
    ORDER BY issueRate DESC
    LIMIT 10
  `);
  
  const report = {
    date: new Date().toISOString().split('T')[0],
    summary: {
      totalRecords: checkResult.checkedCount,
      issueRecords: checkResult.issueCount,
      issueRate: (checkResult.issueCount / checkResult.checkedCount * 100).toFixed(2) + '%'
    },
    statusDistribution: stats.map(s => ({
      status: s.dqStatus,
      count: s.count,
      percentage: parseFloat(s.percentage).toFixed(2) + '%'
    })),
    topIssueReasons: topReasons.map(r => ({
      reason: r.dqReason,
      count: r.count
    })),
    suspiciousSKUs: dirtySKUs.map(d => ({
      skuName: d.skuName,
      issueCount: d.issueCount,
      issueRate: parseFloat(d.issueRate).toFixed(2) + '%'
    })),
    detailedIssues: {
      sameNameDifferentProduct: checkResult.issues.sameNameDifferentProduct.length,
      missingUnitConversion: checkResult.issues.missingUnitConversion.length
    }
  };
  
  // 保存报告到文件
  const reportDir = path.join(__dirname, '../data/dq_reports');
  if (!fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }
  
  const reportPath = path.join(reportDir, `dq_report_${report.date}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  
  console.log(`   ✓ 报告已保存到: ${reportPath}\n`);
  
  // 打印报告摘要
  console.log('📊 数据质量报告摘要:');
  console.log(`   日期: ${report.date}`);
  console.log(`   总记录数: ${report.summary.totalRecords}`);
  console.log(`   问题记录数: ${report.summary.issueRecords}`);
  console.log(`   问题比例: ${report.summary.issueRate}\n`);
  
  console.log('   状态分布:');
  for (const stat of report.statusDistribution) {
    console.log(`     ${stat.status}: ${stat.count} (${stat.percentage})`);
  }
  console.log();
  
  if (report.topIssueReasons.length > 0) {
    console.log('   Top问题原因:');
    for (const reason of report.topIssueReasons.slice(0, 5)) {
      console.log(`     - ${reason.reason}: ${reason.count}条`);
    }
    console.log();
  }
  
  if (report.suspiciousSKUs.length > 0) {
    console.log('   疑似脏数据SKU:');
    for (const sku of report.suspiciousSKUs.slice(0, 5)) {
      console.log(`     - ${sku.skuName}: ${sku.issueCount}条问题 (${sku.issueRate})`);
    }
    console.log();
  }
  
  return report;
}

/**
 * 主函数
 */
async function main() {
  console.log('=== 数据质量检查工具 ===\n');
  
  console.log('连接数据库...');
  const conn = await createConnection();
  console.log('✓ 数据库连接成功\n');
  
  try {
    // 1. 检查数据质量
    const checkResult = await checkDataQuality(conn);
    
    // 2. 更新待标注池
    if (checkResult.issueCount > 0) {
      await updatePendingPool(conn, checkResult.issues);
    } else {
      console.log('   ✓ 未发现需要标注的问题\n');
    }
    
    // 3. 生成每日报告
    const report = await generateDailyReport(conn, checkResult);
    
    console.log('=== 检查完成 ===');
    
    // 验收标准检查
    const comparableRate = parseFloat(report.statusDistribution.find(s => s.status === '可比')?.percentage || '0');
    if (comparableRate >= 70) {
      console.log(`✅ 验收通过: 可比数据占比 ${comparableRate}% ≥ 70%`);
    } else {
      console.log(`⚠️  验收未通过: 可比数据占比 ${comparableRate}% < 70%`);
    }
    
  } finally {
    await conn.end();
    console.log('\n✓ 数据库连接已关闭');
  }
}

main().catch(error => {
  console.error('\n✗ 检查失败:', error);
  process.exit(1);
});
