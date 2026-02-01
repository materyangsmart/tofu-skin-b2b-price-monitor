#!/usr/bin/env node
/**
 * 生成人工导入价格的Excel模板
 * 
 * 使用方式：
 * node scripts/generate_import_template.mjs
 */

import XLSX from 'xlsx';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 模板字段定义
const templateHeaders = [
  '采集日期',
  '渠道名称',
  '城市',
  '商品名称',
  '规格',
  '价格',
  '单位',
  '库存状态',
  '价格语境',
  '账户角色',
  '是否含配送',
  '配送费说明',
  '商品链接',
  '备注'
];

// 示例数据
const exampleData = [
  [
    '2026-02-01',
    '望家欢',
    '杭州',
    '千张',
    '500g/袋',
    '9.80',
    '袋',
    '有货',
    '集采价',
    '食堂',
    '是',
    '免费配送',
    'https://www.wjhfood.com/product/12345',
    '促销活动'
  ],
  [
    '2026-02-01',
    '美菜',
    '杭州',
    '千张结',
    '1kg/袋',
    '18.50',
    '袋',
    '有货',
    '合同价',
    '餐饮',
    '是',
    '满100元免配送费',
    'https://www.meicai.cn/product/67890',
    ''
  ]
];

// 字段说明
const fieldDescriptions = [
  ['字段名', '说明', '示例值', '必填', '可选值'],
  ['采集日期', '价格采集日期，格式：YYYY-MM-DD', '2026-02-01', '是', ''],
  ['渠道名称', '平台名称', '望家欢', '是', '望家欢/美菜/菜亿箩/快驴/叮咚'],
  ['城市', '城市名称', '杭州', '是', '苏州/无锡/常州/镇江/南京/嘉兴/杭州/宁波/金华'],
  ['商品名称', '平台显示的商品名称', '千张', '是', ''],
  ['规格', '净重/包装规格', '500g/袋', '是', ''],
  ['价格', '单价（元），保留2位小数', '9.80', '是', ''],
  ['单位', '计价单位', '袋', '是', '袋/kg/斤/盒'],
  ['库存状态', '库存情况', '有货', '是', '有货/无货/缺货'],
  ['价格语境', '价格类型', '集采价', '是', '集采价/合同价/公开价/活动价/未知'],
  ['账户角色', '采购账户类型', '食堂', '是', '食堂/餐饮/企业/个人/未知'],
  ['是否含配送', '价格是否包含配送费', '是', '是', '是/否'],
  ['配送费说明', '配送费口径说明', '免费配送', '否', ''],
  ['商品链接', '商品详情页URL', 'https://...', '否', ''],
  ['备注', '其他补充信息', '促销活动', '否', '']
];

function generateTemplate() {
  console.log('📝 生成人工导入价格Excel模板...\n');
  
  // 创建工作簿
  const workbook = XLSX.utils.book_new();
  
  // Sheet 1: 数据录入模板
  const dataSheet = XLSX.utils.aoa_to_sheet([
    templateHeaders,
    ...exampleData
  ]);
  
  // 设置列宽
  dataSheet['!cols'] = [
    { wch: 12 },  // 采集日期
    { wch: 10 },  // 渠道名称
    { wch: 8 },   // 城市
    { wch: 12 },  // 商品名称
    { wch: 12 },  // 规格
    { wch: 8 },   // 价格
    { wch: 6 },   // 单位
    { wch: 10 },  // 库存状态
    { wch: 10 },  // 价格语境
    { wch: 10 },  // 账户角色
    { wch: 12 },  // 是否含配送
    { wch: 20 },  // 配送费说明
    { wch: 40 },  // 商品链接
    { wch: 20 }   // 备注
  ];
  
  XLSX.utils.book_append_sheet(workbook, dataSheet, '价格数据录入');
  
  // Sheet 2: 字段说明
  const descSheet = XLSX.utils.aoa_to_sheet(fieldDescriptions);
  descSheet['!cols'] = [
    { wch: 12 },  // 字段名
    { wch: 30 },  // 说明
    { wch: 20 },  // 示例值
    { wch: 6 },   // 必填
    { wch: 40 }   // 可选值
  ];
  
  XLSX.utils.book_append_sheet(workbook, descSheet, '字段说明');
  
  // 保存文件
  const outputPath = join(__dirname, '../data/manual_import_template.xlsx');
  XLSX.writeFile(workbook, outputPath);
  
  console.log('✅ Excel模板生成成功！');
  console.log(`📁 文件路径: ${outputPath}\n`);
  console.log('📋 模板包含:');
  console.log('  - Sheet 1: 价格数据录入（含2条示例数据）');
  console.log('  - Sheet 2: 字段说明（详细说明每个字段的含义和可选值）\n');
  console.log('💡 使用说明:');
  console.log('  1. 打开Excel模板');
  console.log('  2. 在"价格数据录入"sheet中填写价格数据');
  console.log('  3. 参考"字段说明"sheet了解每个字段的要求');
  console.log('  4. 保存后使用导入脚本导入数据\n');
}

generateTemplate();
