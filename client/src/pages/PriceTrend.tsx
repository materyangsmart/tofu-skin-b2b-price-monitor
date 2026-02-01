import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { trpc } from "@/lib/trpc";
import { useState } from "react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Area, ComposedChart } from "recharts";
import { toast } from "sonner";

export default function PriceTrend() {
  const [selectedSkuId, setSelectedSkuId] = useState<number | null>(null);
  const [selectedCityIds, setSelectedCityIds] = useState<number[]>([]);

  const { data: skus } = trpc.sku.list.useQuery();
  const { data: cities } = trpc.city.list.useQuery();
  const { data: channels } = trpc.channel.list.useQuery();

  const { data: trendData, isLoading: isTrendLoading } = trpc.price.trendData.useQuery(
    {
      skuId: selectedSkuId!,
      cityIds: selectedCityIds.length > 0 ? selectedCityIds : cities?.map(c => c.id) || [],
      days: 30,
    },
    {
      enabled: selectedSkuId !== null && (cities?.length || 0) > 0,
    }
  );

  // 处理城市选择
  const handleCityToggle = (cityId: number) => {
    setSelectedCityIds(prev => 
      prev.includes(cityId) 
        ? prev.filter(id => id !== cityId)
        : [...prev, cityId]
    );
  };

  // 转换数据为图表格式
  const chartData = trendData ? (() => {
    const dateMap: Record<string, any> = {};
    
    Object.entries(trendData).forEach(([channelKey, dataPoints]) => {
      const channelId = parseInt(channelKey.replace('channel_', ''));
      const channelName = channels?.find(c => c.id === channelId)?.name || `渠道${channelId}`;
      
      dataPoints.forEach((point: any) => {
        if (!dateMap[point.date]) {
          dateMap[point.date] = { date: point.date };
        }
        dateMap[point.date][`${channelName}_p10`] = point.p10;
        dateMap[point.date][`${channelName}_p50`] = point.p50;
        dateMap[point.date][`${channelName}_p90`] = point.p90;
      });
    });
    
    return Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));
  })() : [];

  // 获取所有渠道名称（用于图例）
  const channelNames = trendData ? Object.keys(trendData).map(key => {
    const channelId = parseInt(key.replace('channel_', ''));
    return channels?.find(c => c.id === channelId)?.name || `渠道${channelId}`;
  }) : [];

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">价格趋势看板</h1>
          <p className="text-muted-foreground mt-2">
            查看不同渠道的价格分布（P10/P50/P90价带）和30天历史趋势
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-foreground">筛选条件</CardTitle>
            <CardDescription className="text-muted-foreground">选择SKU和城市查看价格趋势</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">选择SKU</label>
                <Select value={selectedSkuId?.toString() || ""} onValueChange={(v) => setSelectedSkuId(parseInt(v))}>
                  <SelectTrigger>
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

              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">选择城市（可多选）</label>
                <div className="flex flex-wrap gap-2">
                  {cities?.map((city) => (
                    <Button
                      key={city.id}
                      variant={selectedCityIds.includes(city.id) ? "default" : "outline"}
                      size="sm"
                      onClick={() => handleCityToggle(city.id)}
                    >
                      {city.name}
                    </Button>
                  ))}
                </div>
                {selectedCityIds.length === 0 && (
                  <p className="text-xs text-muted-foreground">未选择时默认显示所有城市</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {!selectedSkuId ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">请先选择SKU以查看价格趋势</p>
            </CardContent>
          </Card>
        ) : isTrendLoading ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">加载中...</p>
            </CardContent>
          </Card>
        ) : !trendData || Object.keys(trendData).length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <p className="text-muted-foreground">暂无价格数据</p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">价格趋势图（元/kg）</CardTitle>
              <CardDescription className="text-muted-foreground">
                实线为中位数（P50），阴影区域为P10-P90价格带
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={400}>
                <ComposedChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis 
                    dataKey="date" 
                    tick={{ fontSize: 12 }}
                    angle={-45}
                    textAnchor="end"
                    height={80}
                  />
                  <YAxis 
                    label={{ value: '价格 (元/kg)', angle: -90, position: 'insideLeft' }}
                  />
                  <Tooltip />
                  <Legend />
                  
                  {channelNames.map((channelName, index) => {
                    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'];
                    const color = colors[index % colors.length];
                    
                    return (
                      <Line
                        key={`${channelName}_p50`}
                        type="monotone"
                        dataKey={`${channelName}_p50`}
                        stroke={color}
                        strokeWidth={2}
                        name={`${channelName} (P50)`}
                        dot={false}
                      />
                    );
                  })}
                </ComposedChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
}
