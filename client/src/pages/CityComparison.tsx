import DashboardLayout from "@/components/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";

export default function CityComparison() {
  const [selectedSkuId, setSelectedSkuId] = useState<number | null>(null);

  const { data: skus } = trpc.sku.list.useQuery();
  const { data: cities } = trpc.city.list.useQuery();

  const { data: comparisonData, isLoading } = trpc.price.cityComparison.useQuery(
    { skuId: selectedSkuId! },
    { enabled: selectedSkuId !== null }
  );

  // 合并城市信息和对比数据
  const enrichedData = comparisonData?.map(item => {
    const city = cities?.find(c => c.id === item.cityId);
    return {
      ...item,
      cityName: city?.name || `城市${item.cityId}`,
    };
  }) || [];

  // 准备图表数据
  const chartData = enrichedData.map(item => ({
    city: item.cityName,
    avgPrice: item.avgPrice,
    volatility: item.volatilityCoefficient * 100, // 转换为百分比
    salesScore: item.avgSalesProxy,
    channelCoverage: item.channelCoverage,
  }));

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">城市对比看板</h1>
          <p className="text-muted-foreground mt-2">
            横向比较江浙沪8个核心城市的市场表现
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">筛选条件</CardTitle>
            <CardDescription className="text-muted-foreground">选择SKU查看城市对比数据</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">选择SKU</label>
              <Select value={selectedSkuId?.toString() || ""} onValueChange={(v) => setSelectedSkuId(parseInt(v))}>
                <SelectTrigger className="max-w-md">
                  <SelectValue placeholder="请选择SKU" />
                </SelectTrigger>
                <SelectContent>
                  {skus?.map((sku) => (
                    <SelectItem key={sku.id} value={sku.id.toString()}>
                      {sku.productType} - {sku.productForm} - {sku.netWeightG}g
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {!selectedSkuId ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">请先选择SKU以查看城市对比数据</p>
            </CardContent>
          </Card>
        ) : isLoading ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">加载中...</p>
            </CardContent>
          </Card>
        ) : !comparisonData || comparisonData.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">暂无对比数据</p>
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">平均价格对比（元/kg）</CardTitle>
                <CardDescription className="text-muted-foreground">各城市的平均价格水平</CardDescription>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="city" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="avgPrice" fill="#3b82f6" name="平均价格 (元/kg)" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-foreground">详细对比数据</CardTitle>
                <CardDescription className="text-muted-foreground">
                  各城市的综合市场表现指标
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-foreground">城市</TableHead>
                      <TableHead className="text-foreground">平均价格（元/kg）</TableHead>
                      <TableHead className="text-foreground">价格波动系数</TableHead>
                      <TableHead className="text-foreground">销量代理指标</TableHead>
                      <TableHead className="text-foreground">渠道覆盖数</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrichedData.map((item) => (
                      <TableRow key={item.cityId}>
                        <TableCell className="font-medium text-foreground">{item.cityName}</TableCell>
                        <TableCell className="text-foreground">{item.avgPrice.toFixed(2)}</TableCell>
                        <TableCell className="text-foreground">
                          {(item.volatilityCoefficient * 100).toFixed(2)}%
                        </TableCell>
                        <TableCell className="text-foreground">{item.avgSalesProxy.toFixed(0)}</TableCell>
                        <TableCell className="text-foreground">{item.channelCoverage}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">价格波动系数对比</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    数值越低表示价格越稳定
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={250}>
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="city" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="volatility" fill="#f59e0b" name="波动系数 (%)" />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-foreground">渠道覆盖对比</CardTitle>
                  <CardDescription className="text-muted-foreground">
                    各城市的渠道覆盖数量
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={250}>
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="city" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="channelCoverage" fill="#10b981" name="渠道数量" />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
