"use client";

import { useState, useEffect } from "react";
import {
  Megaphone,
  Plus,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  Send,
  Users,
  CreditCard
} from "lucide-react";

interface CampaignEstimate {
  recipientCount: number;
  messageCategory: string;
  metaUnitRate: number;
  estimatedSubtotal: number;
  gstRatePercent: number;
  estimatedGst: number;
  totalEstimatedCost: number;
  notes: string;
}

export default function CampaignsPage() {
  const [metrics, setMetrics] = useState({
    totalCampaigns: 0,
    draft: 0,
    awaitingApproval: 0,
    approved: 0,
    scheduled: 0,
    completed: 0,
    totalMessagesSubmitted: 0,
    totalMessagesDelivered: 0,
    totalMessagesRead: 0,
    totalMessagesFailed: 0,
    estimatedMetaChargesInr: 0
  });

  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Wizard States
  const [showModal, setShowModal] = useState(false);
  const [campaignName, setCampaignName] = useState("");
  const [objective, setObjective] = useState("Home Loan Awareness");
  const [selectedTemplate, setSelectedTemplate] = useState("home_loan_welcome");
  const [selectedCategory, setSelectedCategory] = useState("Home Loan");
  const [batchSize, setBatchSize] = useState(10);
  const [audienceSummary, setAudienceSummary] = useState<any>(null);
  const [costEstimate, setCostEstimate] = useState<CampaignEstimate | null>(null);
  const [creating, setCreating] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/campaigns");
      if (res.ok) {
        const data = await res.json();
        if (data.metrics) setMetrics(data.metrics);
        if (data.campaigns) setCampaigns(data.campaigns);
      }

      // Fetch templates
      const tmplRes = await fetch("/api/campaigns?action=templates");
      if (tmplRes.ok) {
        const tmplData = await tmplRes.json();
        if (tmplData.templates) setTemplates(tmplData.templates);
      }
    } catch (e) {
      console.error("Failed to fetch campaigns", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  // Update estimate when batch size or template changes
  useEffect(() => {
    const fetchEstimate = async () => {
      try {
        const count = audienceSummary ? audienceSummary.eligibleCount : batchSize;
        const res = await fetch(`/api/campaigns?action=estimate&recipientCount=${count}&category=MARKETING`);
        if (res.ok) {
          const data = await res.json();
          if (data.estimate) setCostEstimate(data.estimate);
        }
      } catch (err) {
        console.error("Estimate calculation error", err);
      }
    };
    fetchEstimate();
  }, [batchSize, audienceSummary]);

  const handleAudienceFilter = async () => {
    try {
      const res = await fetch(`/api/campaigns?action=filter&loanCategories=${encodeURIComponent(selectedCategory)}`);
      if (res.ok) {
        const data = await res.json();
        setAudienceSummary(data.audienceSummary);
      }
    } catch (err) {
      console.error("Audience filter error", err);
    }
  };

  const handleCreateDraft = async () => {
    if (!campaignName) {
      alert("Please enter a campaign name");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_DRAFT",
          name: campaignName,
          objective,
          templateName: selectedTemplate,
          batchSize,
          audienceFilter: { loanCategories: [selectedCategory], requireExplicitConsent: true }
        })
      });
      const data = await res.json();
      if (data.success) {
        setShowModal(false);
        setCampaignName("");
        setActionMessage(`Campaign "${data.campaign.name}" created in DRAFT status.`);
        fetchData();
      } else {
        alert(data.message || "Failed to create campaign");
      }
    } catch (err) {
      console.error(err);
      alert("Error creating campaign");
    } finally {
      setCreating(false);
    }
  };

  const handleApprove = async (campaignId: string) => {
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "TRANSITION_STATUS",
          campaignId,
          nextStatus: "APPROVED"
        })
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage(`Campaign ${campaignId} successfully APPROVED by Owner (Sachin Shinde).`);
        fetchData();
      } else {
        alert(data.message || "Failed to approve campaign");
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleStagingBatchExecute = async (campaignId: string) => {
    setExecutingId(campaignId);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "EXECUTE_STAGING_BATCH",
          campaignId,
          mode: "DRY_RUN"
        })
      });
      const data = await res.json();
      if (data.success) {
        setActionMessage(`✅ Staging batch simulation completed! ${data.message}`);
        fetchData();
      } else {
        alert(data.message || "Staging batch failed");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setExecutingId(null);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Megaphone className="h-7 w-7 text-indigo-600" />
            Option 1: Direct Meta WhatsApp Campaign Engine
          </h1>
          <p className="text-sm text-gray-600 mt-1">
            Canonical Google Sheets CRM • Direct Meta Cloud API Sender: <span className="font-semibold text-gray-800">+91 72491 08474</span> (WABA: <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">1062614709598311</code>)
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchData}
            className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-600 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 shadow-sm"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
          <button
            onClick={() => { setShowModal(true); handleAudienceFilter(); }}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shadow font-medium text-sm"
          >
            <Plus className="h-4 w-4" /> Create Campaign
          </button>
        </div>
      </div>

      {/* Meta Billing & Compliance Alert Banner */}
      <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-r-lg shadow-sm">
        <div className="flex items-start">
          <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 mr-3 flex-shrink-0" />
          <div className="text-sm">
            <h3 className="font-semibold text-amber-800">
              Meta WhatsApp Billing Hold Active (Error 131042 — Owner Action Required)
            </h3>
            <p className="text-amber-700 mt-1">
              WABA <code className="font-mono bg-amber-100 px-1 rounded">1062614709598311</code> is currently tied to expired credit line <span className="font-medium">AISENSY COMMUNICATIONS PRIVATE LIMITED</span>.
              Outbound live message dispatches are strictly disabled. To enable live messaging, owner Sachin Shinde must attach a business debit/credit card in Meta Business Suite Payment Settings. Dry-run staging tests remain fully operational.
            </p>
          </div>
        </div>
      </div>

      {actionMessage && (
        <div className="bg-green-50 border-l-4 border-green-500 p-3 rounded-r-lg text-sm text-green-800 flex items-center justify-between">
          <span>{actionMessage}</span>
          <button onClick={() => setActionMessage(null)} className="text-green-600 font-bold ml-4">✕</button>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">Total Campaigns</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{metrics.totalCampaigns}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">In Draft</div>
          <div className="text-2xl font-bold text-amber-600 mt-1">{metrics.draft}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">Approved</div>
          <div className="text-2xl font-bold text-indigo-600 mt-1">{metrics.approved}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">Messages Submitted</div>
          <div className="text-2xl font-bold text-blue-600 mt-1">{metrics.totalMessagesSubmitted}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">Messages Delivered</div>
          <div className="text-2xl font-bold text-green-600 mt-1">{metrics.totalMessagesDelivered}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm">
          <div className="text-xs text-gray-500 font-medium">Est. Meta Fees (INR)</div>
          <div className="text-2xl font-bold text-purple-600 mt-1">₹{metrics.estimatedMetaChargesInr.toFixed(2)}</div>
        </div>
      </div>

      {/* Campaigns Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
          <h2 className="font-semibold text-gray-800">Controlled Campaign Registry</h2>
          <span className="text-xs text-gray-500">DPDP Act 2023 & Meta India Rate Card Enforced</span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-gray-500">Loading campaigns...</div>
        ) : campaigns.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            <Megaphone className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="font-medium">No campaigns created yet.</p>
            <p className="text-xs text-gray-400 mt-1">Click "Create Campaign" to initiate a low-cost, consent-validated WhatsApp campaign.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600 border-b">
                <tr>
                  <th className="py-3 px-4">Campaign Name</th>
                  <th className="py-3 px-4">Template</th>
                  <th className="py-3 px-4">Batch Size</th>
                  <th className="py-3 px-4">Est. Cost (₹)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50/50">
                    <td className="py-3 px-4 font-medium text-gray-900">{c.name}</td>
                    <td className="py-3 px-4 text-gray-600 font-mono text-xs">{c.templateName}</td>
                    <td className="py-3 px-4 text-gray-600">{c.batchSize}</td>
                    <td className="py-3 px-4 text-purple-700 font-semibold">
                      ₹{c.costEstimate?.totalEstimatedCost || 0}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        c.status === "APPROVED" ? "bg-green-100 text-green-800" :
                        c.status === "DRAFT" ? "bg-amber-100 text-amber-800" :
                        c.status === "COMPLETED" ? "bg-blue-100 text-blue-800" :
                        "bg-gray-100 text-gray-800"
                      }`}>
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        {c.status === "DRAFT" && (
                          <button
                            onClick={() => handleApprove(c.id)}
                            className="px-2.5 py-1 text-xs bg-indigo-50 text-indigo-700 border border-indigo-200 rounded hover:bg-indigo-100 font-medium"
                          >
                            Approve (Owner)
                          </button>
                        )}
                        {c.status === "APPROVED" && (
                          <button
                            onClick={() => handleStagingBatchExecute(c.id)}
                            disabled={executingId === c.id}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-green-600 text-white rounded hover:bg-green-700 font-medium shadow-sm"
                          >
                            <Send className="h-3 w-3" />
                            {executingId === c.id ? "Testing..." : "Staging Dry-Run"}
                          </button>
                        )}
                        {c.status === "COMPLETED" && (
                          <span className="text-xs text-gray-400 flex items-center gap-1">
                            <CheckCircle className="h-3.5 w-3.5 text-green-500" /> Done
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Campaign Creation Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex justify-between items-center border-b pb-3">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Plus className="h-5 w-5 text-indigo-600" /> Create WhatsApp Cloud API Campaign
              </h2>
              <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <label className="block font-medium text-gray-700 mb-1">Campaign Name</label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="e.g. Nov 2026 Home Loan Advisory Outreach"
                  className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Target Loan Category</label>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="Home Loan">Home Loan</option>
                    <option value="Mortgage Loan">Mortgage Loan</option>
                    <option value="Business Loan">Business Loan</option>
                    <option value="Personal Loan">Personal Loan</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Staging Batch Limit</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={batchSize}
                    onChange={(e) => setBatchSize(parseInt(e.target.value) || 10)}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                  <span className="text-xs text-gray-500">Max 50 for safety</span>
                </div>
              </div>

              <div>
                <label className="block font-medium text-gray-700 mb-1">Select Meta Approved Template</label>
                <select
                  value={selectedTemplate}
                  onChange={(e) => setSelectedTemplate(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg font-mono text-xs"
                >
                  {templates.length > 0 ? (
                    templates.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name} ({t.category} - {t.language})
                      </option>
                    ))
                  ) : (
                    <option value="home_loan_welcome">home_loan_welcome (MARKETING - en)</option>
                  )}
                </select>
              </div>

              {/* Audience Filtering Preview from Google Sheets */}
              <div className="bg-gray-50 p-3 rounded-lg border border-gray-200">
                <div className="flex justify-between items-center mb-2">
                  <span className="font-semibold text-gray-800 flex items-center gap-1.5">
                    <Users className="h-4 w-4 text-indigo-600" /> Canonical Google Sheets Audience
                  </span>
                  <button
                    onClick={handleAudienceFilter}
                    className="text-xs text-indigo-600 font-semibold hover:underline"
                  >
                    Refresh Audience
                  </button>
                </div>
                {audienceSummary ? (
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-white p-2 rounded border">
                      <div className="text-gray-500">Eligible (Opted-in)</div>
                      <div className="font-bold text-green-600 text-sm">{audienceSummary.eligibleCount}</div>
                    </div>
                    <div className="bg-white p-2 rounded border">
                      <div className="text-gray-500">Suppressed (Opted-out/STOP)</div>
                      <div className="font-bold text-red-600 text-sm">{audienceSummary.suppressedCount}</div>
                    </div>
                    <div className="bg-white p-2 rounded border">
                      <div className="text-gray-500">Total in CRM</div>
                      <div className="font-bold text-gray-800 text-sm">{audienceSummary.totalCustomersInSheets}</div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-gray-500">Click refresh to inspect eligible contacts.</div>
                )}
              </div>

              {/* Meta Rate Card Cost Estimator */}
              {costEstimate && (
                <div className="bg-indigo-50/60 p-3 rounded-lg border border-indigo-100 space-y-1 text-xs">
                  <div className="font-semibold text-indigo-900 flex items-center gap-1.5">
                    <CreditCard className="h-4 w-4 text-indigo-700" /> Meta Cost Estimator (India Rate Card)
                  </div>
                  <div className="flex justify-between text-gray-700 pt-1">
                    <span>Recipients ({costEstimate.recipientCount}) × Base Rate (₹{costEstimate.metaUnitRate}):</span>
                    <span>₹{costEstimate.estimatedSubtotal}</span>
                  </div>
                  <div className="flex justify-between text-gray-700">
                    <span>GST ({costEstimate.gstRatePercent}%):</span>
                    <span>₹{costEstimate.estimatedGst}</span>
                  </div>
                  <div className="flex justify-between font-bold text-indigo-900 border-t border-indigo-200 pt-1 text-sm">
                    <span>Total Estimated Meta Cost:</span>
                    <span>₹{costEstimate.totalEstimatedCost}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateDraft}
                disabled={creating}
                className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow disabled:opacity-50"
              >
                {creating ? "Creating..." : "Save Draft"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
