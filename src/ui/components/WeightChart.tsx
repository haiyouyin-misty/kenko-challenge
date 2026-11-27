import { memo, useMemo } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getWeightChartDomain, type WeightPoint } from '@/domain/weight'

interface Props {
  series: WeightPoint[]
}

/**
 * 体重の推移。
 * 日々の値と 7日移動平均を並べて、短期の上下に一喜一憂しないようにする。
 * 読み込みを軽くするため、この画面でだけ遅延読み込みする。
 *
 * `memo` で包んでいるのは、親が再描画されるたびにグラフ全体を
 * 描き直さないため。グラフの描画は重く、その間 画面が固まって見える。
 * 詳細は docs/PERFORMANCE_AUDIT.md
 */
export const WeightChart = memo(function WeightChart({ series }: Props) {
  const domain = useMemo(() => getWeightChartDomain(series), [series])

  const data = useMemo(
    () =>
      series.map((point) => ({
        date: `${Number(point.date.slice(5, 7))}/${Number(point.date.slice(8, 10))}`,
        weight: point.weight,
        average: point.movingAverage,
      })),
    [series],
  )

  return (
    <div className="h-56 w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <CartesianGrid stroke="#eeeae3" vertical={false} />
          <XAxis
            dataKey="date"
            tick={{ fill: '#6f6960', fontSize: 13 }}
            tickLine={false}
            axisLine={{ stroke: '#ddd8d0' }}
          />
          <YAxis
            domain={domain ?? ['auto', 'auto']}
            tick={{ fill: '#6f6960', fontSize: 13 }}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            formatter={(value, name) => [
              `${String(value ?? '')}kg`,
              name === 'average' ? '7日平均' : '体重',
            ]}
            labelStyle={{ color: '#322f2b' }}
            contentStyle={{
              borderRadius: 12,
              border: '1px solid #ddd8d0',
              fontSize: 15,
            }}
          />
          <Line
            type="monotone"
            dataKey="weight"
            stroke="#8ecfae"
            strokeWidth={2}
            dot={{ r: 3, fill: '#4a9d7a' }}
            connectNulls
          />
          <Line
            type="monotone"
            dataKey="average"
            stroke="#4a9d7a"
            strokeWidth={3}
            dot={false}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
})
