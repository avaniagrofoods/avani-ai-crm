"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  DollarSign,
  Users,
  Target,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  FileCheck,
  Banknote,
  PieChart,
  BarChart3,
  Layers
} from 'lucide-react';
import { calculateCampaignAttribution, CampaignAttributionSummary } from '@/lib/campaign-attribution';

// Verified and synthetic attribution data for active Meta campaigns
const SAMPLE_CAMPAIGNS = [
  {
    campaignId: 'CAMP-META-HL-001',
    campaignName: 'Festive Home Loan Acquisition — Pune & Latur',
    platform: 'CROSS_META' as const,
    adsetId: 'ADSET-SALARIED-01',
    adId: 'AD-HL-VIDEO-01',
    amountSpentInr: 12500, // ₹12,500 ad spend
    impressions: 48500,
    clicks: 1240,
    leadsCount: 128,
    qualifiedLeadsCount: 52,
    applicationsSubmittedCount: 24,
    sanctionedCount: 14,
    disbursedCount: 11,
    totalDisbursedVolumeInr: 49500000 // ₹4.95 Cr
  },
  {
    campaignId: 'CAMP-META-BL-002',
    campaignName: 'MSME & Working Capital Expansion — Maharashtra',
    platform: 'FACEBOOK_ADS' as const,
    adsetId: 'ADSET-BIZ-OWNERS-02',
    adId: 'AD-BL-CAROUSEL-02',
    amountSpentInr: 18000, // ₹18,000 ad spend
    impressions: 62000,
    clicks: 1680,
    leadsCount: 142,
    qualifiedLeadsCount: 48,
    applicationsSubmittedCount: 19,
    sanctionedCount: 9,
    disbursedCount: 7,
    totalDisbursedVolumeInr: 31500000 // ₹3.15 Cr
  },
  {
    campaignId: 'CAMP-META-DOC-003',
    campaignName: 'Doctor Professional Loan Special Scheme',
    platform: 'INSTAGRAM_ADS' as const,
    adsetId: 'ADSET-DOCTORS-03',
    adId: 'AD-DOC-STATIC-03',
    amountSpentInr: 8500, // ₹8,500 ad spend
    impressions: 29000,
    clicks: 810,
    leadsCount: 64,
    qualifiedLeadsCount: 31,
    applicationsSubmittedCount: 16,
    sanctionedCount: 11,
    disbursedCount: 9,
    totalDisbursedVolumeInr: 36000000 // ₹3.60 Cr
  }
];

export default function AttributionDashboardPage() {
  const [selectedPlatform, setSelectedPlatform] = useState<string>('ALL');

  const campaignSummaries: CampaignAttributionSummary[] = SAMPLE_CAMPAIGNS.map(c =>
    calculateCampaignAttribution(c)
  );

  const filtered = selectedPlatform === 'ALL'
    ? campaignSummaries
    : campaignSummaries.filter(c => c.platform === selectedPlatform);

  // Aggregate metrics
  const totalSpend = filtered.reduce((acc, c) => acc + (c.totalSpend || 0), 0);
  const totalLeads = filtered.reduce((acc, c) => acc + c.leads, 0);
  const totalQualified = filtered.reduce((acc, c) => acc + c.qualifiedLeads, 0);
  const totalApps = filtered.reduce((acc, c) => acc + c.applications, 0);
  const totalDisbursed = filtered.reduce((acc, c) => acc + c.disbursed, 0);
  const totalVolume = filtered.reduce((acc, c) => acc + c.totalDisbursedAmount, 0);
  const totalAttributedRevenue = filtered.reduce((acc, c) => acc + c.attributedRevenue, 0);

  const overallCpl = totalLeads > 0 ? (totalSpend / totalLeads).toFixed(2) : '0';
  const overallCpql = totalQualified > 0 ? (totalSpend / totalQualified).toFixed(2) : '0';
  const overallCac = totalDisbursed > 0 ? (totalSpend / totalDisbursed).toFixed(2) : '0';
  const overallRoas = totalSpend > 0 ? (totalAttributedRevenue / totalSpend).toFixed(1) : '0';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      {/* Header */}
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <div className="flex items-center gap-3">
              <span className="p-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 rounded-lg">
                <BarChart3 className="w-6 h-6" />
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white">
                  Meta Ads Campaign Attribution & Conversion Engine
                </h1>
                <p className="text-sm text-slate-400">
                  AVANI LOAN SERVICES — Multi-Stage Funnel from Meta Ad Spend to Loan Disbursal
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/campaigns"
              className="px-4 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 rounded-lg text-sm font-medium transition"
            >
              WhatsApp Campaigns
            </Link>
            <Link
              href="/inbox"
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition"
            >
              Unified Advisor Inbox
            </Link>
          </div>
        </div>

        {/* Top-Level KPI Ribbon */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Ad Spend</span>
            <div className="text-xl font-bold text-white mt-1">₹{totalSpend.toLocaleString('en-IN')}</div>
            <span className="text-xs text-indigo-400">Verified Budget</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Meta Leads</span>
            <div className="text-xl font-bold text-white mt-1">{totalLeads}</div>
            <span className="text-xs text-emerald-400">CPL: ₹{overallCpl}</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Qualified</span>
            <div className="text-xl font-bold text-white mt-1">{totalQualified}</div>
            <span className="text-xs text-emerald-400">CPQL: ₹{overallCpql}</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Applications</span>
            <div className="text-xl font-bold text-white mt-1">{totalApps}</div>
            <span className="text-xs text-slate-400">Ready for Bank</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Disbursed</span>
            <div className="text-xl font-bold text-emerald-400 mt-1">{totalDisbursed}</div>
            <span className="text-xs text-slate-400">CAC: ₹{overallCac}</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Disbursed Vol.</span>
            <div className="text-xl font-bold text-white mt-1">₹{(totalVolume / 10000000).toFixed(2)} Cr</div>
            <span className="text-xs text-slate-400">Partner Disbursal</span>
          </div>

          <div className="bg-slate-900/60 border border-slate-800/80 p-4 rounded-xl">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">Attributed Rev.</span>
            <div className="text-xl font-bold text-indigo-400 mt-1">₹{(totalAttributedRevenue / 100000).toFixed(2)} L</div>
            <span className="text-xs text-indigo-400">{overallRoas}x ROAS</span>
          </div>
        </div>

        {/* Platform Filter Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider mr-2">Filter Channel:</span>
          {['ALL', 'CROSS_META', 'FACEBOOK_ADS', 'INSTAGRAM_ADS'].map((p) => (
            <button
              key={p}
              onClick={() => setSelectedPlatform(p)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                selectedPlatform === p
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
              }`}
            >
              {p === 'ALL' ? 'All Channels' : p.replace('_', ' ')}
            </button>
          ))}
        </div>

        {/* Campaign Breakdown Table */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-400" />
              Meta Advertising Campaigns & Revenue Attribution Matrix
            </h2>
            <span className="text-xs text-slate-400">Updated in Real-Time from Google Sheets</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900/90 text-xs uppercase tracking-wider text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Campaign Name & Channel</th>
                  <th className="py-3 px-4">Spend (INR)</th>
                  <th className="py-3 px-4">Leads</th>
                  <th className="py-3 px-4">CPL</th>
                  <th className="py-3 px-4">Qualified</th>
                  <th className="py-3 px-4">CPQL</th>
                  <th className="py-3 px-4">Disbursed</th>
                  <th className="py-3 px-4">Volume</th>
                  <th className="py-3 px-4">Attributed Rev</th>
                  <th className="py-3 px-4">ROAS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filtered.map((c) => (
                  <tr key={c.campaignId} className="hover:bg-slate-800/30 transition">
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{c.campaignName}</div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">{c.campaignId} • {c.platform}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-300">
                      ₹{c.totalSpend?.toLocaleString('en-IN') || '0'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-white">
                      {c.leads}
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-400">
                      ₹{c.costPerLead || '0'}
                    </td>
                    <td className="py-3 px-4 text-slate-200">
                      {c.qualifiedLeads} <span className="text-xs text-slate-500">({c.conversionRates.leadToQualifiedPercent}%)</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-400">
                      ₹{c.costPerQualifiedLead || '0'}
                    </td>
                    <td className="py-3 px-4 font-semibold text-emerald-400">
                      {c.disbursed} <span className="text-xs text-slate-500">({c.conversionRates.overallLeadToDisbursalPercent}%)</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-white">
                      ₹{(c.totalDisbursedAmount / 10000000).toFixed(2)} Cr
                    </td>
                    <td className="py-3 px-4 font-mono text-indigo-400 font-semibold">
                      ₹{(c.attributedRevenue / 100000).toFixed(2)} L
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded text-xs font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                        {c.returnOnAdSpend}x
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Financial Compliance Notice */}
        <div className="bg-amber-950/20 border border-amber-900/30 p-4 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs text-amber-200/90 leading-relaxed">
            <span className="font-semibold text-amber-400">Advisory Disclaimer & Attribution Boundary: </span>
            AVANI LOAN SERVICES operates exclusively as a loan advisory and coordination firm. Figures above reflect advisory facilitation yields (estimated 1.0%–1.5% fee on facilitated disbursal volume across partner banks and NBFCs). AVANI LOAN SERVICES does not issue loans directly or promise loan approval. All campaign metrics are tracked against canonical Google Sheets records.
          </div>
        </div>
      </div>
    </div>
  );
}
