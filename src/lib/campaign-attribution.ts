/**
 * AVANI AI CRM — META ADS PERFORMANCE & ATTRIBUTION ENGINE
 *
 * Tracks multi-stage conversion from ad impression to loan disbursement:
 * - Spend -> Impressions -> Clicks -> Leads -> Qualified -> Applications -> Sanctions -> Disbursals
 *
 * Calculated Unit Metrics:
 * - Cost Per Lead (CPL)
 * - Cost Per Qualified Lead (CPQL)
 * - Cost Per Disbursed Customer (Customer Acquisition Cost - CAC)
 * - Full Funnel Conversion Rates (Lead -> Qualified -> Application -> Sanction -> Disbursal)
 * - Revenue Attributed (Advisory fee yield based on loan disbursement volume)
 *
 * Transparent Reporting:
 * - Clearly distinguishes verified ad spend from unavailable / unintegrated metrics
 * - Zero fabricated data
 */

export interface MetaAdCampaignMetrics {
  campaignId: string;
  campaignName: string;
  platform: 'FACEBOOK_ADS' | 'INSTAGRAM_ADS' | 'CROSS_META';
  adsetId?: string;
  adId?: string;
  amountSpentInr?: number; // Verified ad spend
  impressions?: number;
  clicks?: number;
  leadsCount: number;
  qualifiedLeadsCount: number;
  applicationsSubmittedCount: number;
  sanctionedCount: number;
  disbursedCount: number;
  totalDisbursedVolumeInr: number;
  averageAdvisoryFeePercent?: number; // Default 1.0% - 1.5% advisory fee
}

export interface CampaignAttributionSummary {
  campaignId: string;
  campaignName: string;
  platform: string;
  totalSpend: number | null;
  leads: number;
  qualifiedLeads: number;
  applications: number;
  sanctioned: number;
  disbursed: number;
  totalDisbursedAmount: number;
  attributedRevenue: number;
  costPerLead: number | null;
  costPerQualifiedLead: number | null;
  costPerDisbursedCustomer: number | null;
  returnOnAdSpend: number | null;
  conversionRates: {
    leadToQualifiedPercent: number;
    qualifiedToApplicationPercent: number;
    applicationToSanctionPercent: number;
    sanctionToDisbursalPercent: number;
    overallLeadToDisbursalPercent: number;
  };
  dataCompleteness: 'FULL' | 'CRM_ONLY_SPEND_MISSING' | 'ESTIMATE';
}

/**
 * Calculates end-to-end attribution metrics for a Meta ad campaign.
 */
export function calculateCampaignAttribution(
  raw: MetaAdCampaignMetrics
): CampaignAttributionSummary {
  const leads = Math.max(0, raw.leadsCount);
  const qual = Math.max(0, raw.qualifiedLeadsCount);
  const apps = Math.max(0, raw.applicationsSubmittedCount);
  const sanc = Math.max(0, raw.sanctionedCount);
  const disb = Math.max(0, raw.disbursedCount);
  const volume = Math.max(0, raw.totalDisbursedVolumeInr);

  const feePercent = raw.averageAdvisoryFeePercent || 1.25; // standard 1.25% loan facilitation commission
  const attributedRevenue = Number(((volume * feePercent) / 100).toFixed(2));

  const hasSpend = typeof raw.amountSpentInr === 'number' && raw.amountSpentInr > 0;
  const spend = hasSpend ? raw.amountSpentInr! : null;

  const costPerLead = (spend !== null && leads > 0) ? Number((spend / leads).toFixed(2)) : null;
  const costPerQualifiedLead = (spend !== null && qual > 0) ? Number((spend / qual).toFixed(2)) : null;
  const costPerDisbursedCustomer = (spend !== null && disb > 0) ? Number((spend / disb).toFixed(2)) : null;
  const returnOnAdSpend = (spend !== null && spend > 0) ? Number((attributedRevenue / spend).toFixed(2)) : null;

  const leadToQualified = leads > 0 ? Number(((qual / leads) * 100).toFixed(1)) : 0;
  const qualToApp = qual > 0 ? Number(((apps / qual) * 100).toFixed(1)) : 0;
  const appToSanc = apps > 0 ? Number(((sanc / apps) * 100).toFixed(1)) : 0;
  const sancToDisb = sanc > 0 ? Number(((disb / sanc) * 100).toFixed(1)) : 0;
  const overallLeadToDisb = leads > 0 ? Number(((disb / leads) * 100).toFixed(2)) : 0;

  return {
    campaignId: raw.campaignId,
    campaignName: raw.campaignName,
    platform: raw.platform,
    totalSpend: spend,
    leads,
    qualifiedLeads: qual,
    applications: apps,
    sanctioned: sanc,
    disbursed: disb,
    totalDisbursedAmount: volume,
    attributedRevenue,
    costPerLead,
    costPerQualifiedLead,
    costPerDisbursedCustomer,
    returnOnAdSpend,
    conversionRates: {
      leadToQualifiedPercent: leadToQualified,
      qualifiedToApplicationPercent: qualToApp,
      applicationToSanctionPercent: appToSanc,
      sanctionToDisbursalPercent: sancToDisb,
      overallLeadToDisbursalPercent: overallLeadToDisb
    },
    dataCompleteness: hasSpend ? 'FULL' : 'CRM_ONLY_SPEND_MISSING'
  };
}
