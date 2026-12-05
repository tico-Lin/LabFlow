// SPDX-License-Identifier: GPL-3.0-or-later

export type ScientificCategoryId =
  | 'all'
  | 'formula'
  | 'chemistry'
  | 'symbol'
  | 'constant'
  | 'template';

export interface ScientificSnippetItem {
  id: string;
  category: Exclude<ScientificCategoryId, 'all'>;
  titleEn: string;
  titleZh: string;
  subtitleEn: string;
  subtitleZh: string;
  keywords: string[];
  markdown: string;
  wordHtml: string;
  slideText: string;
  previewDisplay: string;
}

export const SCIENTIFIC_INSERT_CATALOG: ScientificSnippetItem[] = [
  // ---- Complex Formulas (LaTeX / Physics / Electrochemistry / Stats) ----
  {
    id: 'eq-dunn',
    category: 'formula',
    titleEn: 'Dunn Voltammetric Separation',
    titleZh: 'Dunn 循環伏安電容貢獻分解式',
    subtitleEn: 'Capacitive vs. diffusion-controlled current',
    subtitleZh: '電容控制與擴散控制電流分解',
    keywords: ['dunn', 'cv', 'capacitive', 'diffusion', '電容', '循環伏安', '動力學', '公式'],
    markdown: '$$i(V) = k_1 \\nu + k_2 \\nu^{1/2}$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">i(V) = k<sub>1</sub>&nu; + k<sub>2</sub>&nu;<sup>1/2</sup></p>',
    slideText: 'i(V) = k₁ν + k₂ν¹/²',
    previewDisplay: 'i(V) = k₁ν + k₂ν¹/²',
  },
  {
    id: 'eq-nernst',
    category: 'formula',
    titleEn: 'Nernst Equation',
    titleZh: '能斯特方程式 (Nernst)',
    subtitleEn: 'Equilibrium electrode potential',
    subtitleZh: '電化學平衡電位公式',
    keywords: ['nernst', 'potential', 'electrochem', '能斯特', '電位', '電化學', '平衡'],
    markdown: '$$E = E^\\circ - \\frac{RT}{nF}\\ln Q$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">E = E&deg; &minus; (RT / nF) ln Q</p>',
    slideText: 'E = E° − (RT / nF) ln Q',
    previewDisplay: 'E = E° − (RT / nF) ln Q',
  },
  {
    id: 'eq-bragg',
    category: 'formula',
    titleEn: "Bragg's Law (XRD)",
    titleZh: '布拉格繞射定律 (XRD)',
    subtitleEn: 'Crystal interplanar d-spacing relation',
    subtitleZh: '晶面間距與繞射角關係式',
    keywords: ['bragg', 'xrd', 'diffraction', '布拉格', '繞射', '晶面', '波長'],
    markdown: '$$n\\lambda = 2d\\sin\\theta$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">n&lambda; = 2d sin&theta;</p>',
    slideText: 'nλ = 2d sinθ',
    previewDisplay: 'nλ = 2d sinθ',
  },
  {
    id: 'eq-scherrer',
    category: 'formula',
    titleEn: 'Scherrer Crystallite Size',
    titleZh: '謝樂晶粒尺寸公式 (Scherrer)',
    subtitleEn: 'XRD peak broadening (FWHM) to crystallite size',
    subtitleZh: '由 XRD 半高寬估算晶粒尺寸',
    keywords: ['scherrer', 'fwhm', 'xrd', 'crystallite', '謝樂', '晶粒', '半高寬'],
    markdown: '$$D = \\frac{K\\lambda}{\\beta\\cos\\theta}$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">D = K&lambda; / (&beta; cos&theta;)</p>',
    slideText: 'D = Kλ / (β cosθ)',
    previewDisplay: 'D = Kλ / (β cosθ)',
  },
  {
    id: 'eq-butler-volmer',
    category: 'formula',
    titleEn: 'Butler–Volmer Kinetics',
    titleZh: '巴特勒-福爾默動力學方程式',
    subtitleEn: 'Overpotential vs. exchange current density',
    subtitleZh: '過電位與交換電流密度關係',
    keywords: ['butler', 'volmer', 'tafel', 'overpotential', '動力學', '過電位', '塔菲爾'],
    markdown: '$$j = j_0 \\left[\\exp\\left(\\frac{\\alpha_a nF\\eta}{RT}\\right) - \\exp\\left(-\\frac{\\alpha_c nF\\eta}{RT}\\right)\\right]$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">j = j<sub>0</sub> [exp(&alpha;<sub>a</sub>nF&eta;/RT) &minus; exp(&minus;&alpha;<sub>c</sub>nF&eta;/RT)]</p>',
    slideText: 'j = j₀ [exp(αₐnFη/RT) − exp(−α𝒸nFη/RT)]',
    previewDisplay: 'j = j₀ [exp(αₐnFη/RT) − exp(−α𝒸nFη/RT)]',
  },
  {
    id: 'eq-gcd-cap',
    category: 'formula',
    titleEn: 'Specific Capacitance (GCD Integral)',
    titleZh: '恆電流充放電比電容積分式',
    subtitleEn: 'Mass-normalized capacitance from discharge curve',
    subtitleZh: '活性質量歸一化比電容計算',
    keywords: ['capacitance', 'gcd', 'specific', 'energy', '比電容', '充放電', '超級電容'],
    markdown: '$$C_{\\text{int}} = \\frac{2 I \\int V\\,dt}{m (\\Delta V)^2}$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">C<sub>int</sub> = 2I &int;V dt / [m(&Delta;V)<sup>2</sup>]</p>',
    slideText: 'C_int = 2I ∫V dt / [m(ΔV)²]',
    previewDisplay: 'C_int = 2I ∫V dt / [m(ΔV)²]',
  },
  {
    id: 'eq-gibbs',
    category: 'formula',
    titleEn: 'Gibbs Free Energy',
    titleZh: '吉布斯自由能方程式',
    subtitleEn: 'Thermodynamic spontaneity & cell potential',
    subtitleZh: '熱力學自發性與電池電動勢',
    keywords: ['gibbs', 'thermo', 'enthalpy', 'entropy', '吉布斯', '自由能', '熱力學'],
    markdown: '$$\\Delta G = \\Delta H - T\\Delta S = -nFE^\\circ$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">&Delta;G = &Delta;H &minus; T&Delta;S = &minus;nFE&deg;</p>',
    slideText: 'ΔG = ΔH − TΔS = −nFE°',
    previewDisplay: 'ΔG = ΔH − TΔS = −nFE°',
  },
  {
    id: 'eq-arrhenius',
    category: 'formula',
    titleEn: 'Arrhenius Equation',
    titleZh: '阿瑞尼士活化能方程式',
    subtitleEn: 'Temperature dependence of reaction rate',
    subtitleZh: '反應速率常數與溫度關係',
    keywords: ['arrhenius', 'activation', 'rate', 'kinetics', '阿瑞尼士', '活化能', '速率'],
    markdown: '$$k = A \\exp\\left(-\\frac{E_a}{RT}\\right)$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">k = A exp(&minus;E<sub>a</sub> / RT)</p>',
    slideText: 'k = A exp(−Eₐ / RT)',
    previewDisplay: 'k = A exp(−Eₐ / RT)',
  },
  {
    id: 'eq-randles-sevcik',
    category: 'formula',
    titleEn: 'Randles–Ševčík Equation',
    titleZh: '蘭德爾斯-謝夫契克方程式',
    subtitleEn: 'Diffusion coefficient from CV peak current',
    subtitleZh: '循環伏安峰值電流與擴散係數',
    keywords: ['randles', 'sevcik', 'diffusion', 'cv', '擴散係數', '峰值電流'],
    markdown: '$$i_p = 2.69\\times 10^5 n^{3/2} A D^{1/2} C \\nu^{1/2}$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">i<sub>p</sub> = 2.69 &times; 10<sup>5</sup> n<sup>3/2</sup> A D<sup>1/2</sup> C &nu;<sup>1/2</sup></p>',
    slideText: 'iₚ = 2.69×10⁵ n³/² A D¹/² C ν¹/²',
    previewDisplay: 'iₚ = 2.69×10⁵ n³/² A D¹/² C ν¹/²',
  },
  {
    id: 'eq-beer-lambert',
    category: 'formula',
    titleEn: 'Beer–Lambert Law (UV-Vis)',
    titleZh: '比爾-朗伯吸收定律 (UV-Vis)',
    subtitleEn: 'Absorbance vs. molar concentration',
    subtitleZh: '吸光度與莫耳濃度線性關係',
    keywords: ['beer', 'lambert', 'uv-vis', 'absorbance', '比爾', '吸光度', '光譜'],
    markdown: '$$A = \\varepsilon b c = -\\log_{10}(T)$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">A = &epsilon; b c = &minus;log<sub>10</sub>(T)</p>',
    slideText: 'A = εbc = −log₁₀(T)',
    previewDisplay: 'A = εbc = −log₁₀(T)',
  },
  {
    id: 'eq-normal-dist',
    category: 'formula',
    titleEn: 'Normal / Gaussian Distribution',
    titleZh: '常態分佈機率密度函數',
    subtitleEn: 'Statistics & peak fitting baseline',
    subtitleZh: '統計學高斯分佈與擬合函數',
    keywords: ['gaussian', 'normal', 'stats', 'statistics', '高斯', '常態分佈', '統計'],
    markdown: '$$f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} \\exp\\left(-\\frac{(x-\\mu)^2}{2\\sigma^2}\\right)$$',
    wordHtml:
      '<p class="lab-eq" style="text-align:center;font-family:Georgia,serif;font-style:italic;background:#f8fafc;border-left:3px solid #2563eb;padding:6px 12px;margin:8px 0;">f(x) = (1 / &sigma;&radic;2&pi;) exp(&minus;(x&minus;&mu;)<sup>2</sup> / 2&sigma;<sup>2</sup>)</p>',
    slideText: 'f(x) = 1/(σ√2π) exp(−(x−μ)² / 2σ²)',
    previewDisplay: 'f(x) = 1/(σ√2π) exp(−(x−μ)² / 2σ²)',
  },

  // ---- Chemical Formulas & Reactions ----
  {
    id: 'chem-h2so4',
    category: 'chemistry',
    titleEn: 'Sulfuric Acid (H₂SO₄)',
    titleZh: '硫酸 (H₂SO₄)',
    subtitleEn: 'MW 98.08 g/mol · Strong acid electrolyte',
    subtitleZh: '分子量 98.08 g/mol · 強酸電解液',
    keywords: ['h2so4', 'sulfuric', 'acid', '硫酸', '強酸', '化學式'],
    markdown: '$\\mathrm{H_2SO_4}$',
    wordHtml: 'H<sub>2</sub>SO<sub>4</sub>',
    slideText: 'H₂SO₄',
    previewDisplay: 'H₂SO₄',
  },
  {
    id: 'chem-koh',
    category: 'chemistry',
    titleEn: 'Potassium Hydroxide (KOH)',
    titleZh: '氫氧化鉀 (KOH)',
    subtitleEn: 'MW 56.11 g/mol · Alkaline supercapacitor electrolyte',
    subtitleZh: '分子量 56.11 g/mol · 鹼性電解液',
    keywords: ['koh', 'potassium', 'hydroxide', 'alkaline', '氫氧化鉀', '鹼性'],
    markdown: '$\\mathrm{KOH}$',
    wordHtml: 'KOH',
    slideText: 'KOH',
    previewDisplay: 'KOH',
  },
  {
    id: 'chem-nacl',
    category: 'chemistry',
    titleEn: 'Sodium Chloride (NaCl)',
    titleZh: '氯化鈉 (NaCl)',
    subtitleEn: 'MW 58.44 g/mol · Standard aqueous salt',
    subtitleZh: '分子量 58.44 g/mol · 標準水溶液鹽類',
    keywords: ['nacl', 'sodium', 'chloride', 'salt', '氯化鈉', '鹽類', '化學式'],
    markdown: '$\\mathrm{NaCl}$',
    wordHtml: 'NaCl',
    slideText: 'NaCl',
    previewDisplay: 'NaCl',
  },
  {
    id: 'chem-hcl',
    category: 'chemistry',
    titleEn: 'Hydrochloric Acid (HCl)',
    titleZh: '鹽酸 (HCl)',
    subtitleEn: 'MW 36.46 g/mol · Strong monoprotic acid',
    subtitleZh: '分子量 36.46 g/mol · 強質子酸',
    keywords: ['hcl', 'hydrochloric', 'acid', '鹽酸', '強酸', '化學式'],
    markdown: '$\\mathrm{HCl}$',
    wordHtml: 'HCl',
    slideText: 'HCl',
    previewDisplay: 'HCl',
  },
  {
    id: 'chem-water-redox',
    category: 'chemistry',
    titleEn: 'Water Electrolysis Reaction',
    titleZh: '水電解氧化還原反應式',
    subtitleEn: 'Standard textbook electrochemical reaction',
    subtitleZh: '標準教科書電化學反應式',
    keywords: ['water', 'h2o', 'redox', 'reaction', '氧化還原', '反應式', '水電解'],
    markdown: '$$\\mathrm{2H_2O \\rightleftharpoons 2H_2 + O_2}$$',
    wordHtml:
      '<p style="text-align:center;font-family:Georgia,serif;background:#f8fafc;padding:6px 10px;border-left:3px solid #0891b2;">2H<sub>2</sub>O &#8652; 2H<sub>2</sub> + O<sub>2</sub></p>',
    slideText: '2H₂O ⇌ 2H₂ + O₂',
    previewDisplay: '2H₂O ⇌ 2H₂ + O₂',
  },
  {
    id: 'chem-acid-base',
    category: 'chemistry',
    titleEn: 'Acid–Base Neutralization',
    titleZh: '酸鹼中和反應式',
    subtitleEn: 'HCl + NaOH → NaCl + H₂O',
    subtitleZh: '標準酸鹼滴定反應式',
    keywords: ['neutralization', 'acid', 'base', 'naoh', 'hcl', '酸鹼中和', '反應式'],
    markdown: '$$\\mathrm{HCl + NaOH \\rightarrow NaCl + H_2O}$$',
    wordHtml:
      '<p style="text-align:center;font-family:Georgia,serif;background:#f8fafc;padding:6px 10px;border-left:3px solid #0891b2;">HCl + NaOH &rarr; NaCl + H<sub>2</sub>O</p>',
    slideText: 'HCl + NaOH → NaCl + H₂O',
    previewDisplay: 'HCl + NaOH → NaCl + H₂O',
  },
  {
    id: 'chem-ethanol',
    category: 'chemistry',
    titleEn: 'Ethanol (C₂H₅OH)',
    titleZh: '乙醇 (C₂H₅OH)',
    subtitleEn: 'MW 46.07 g/mol · Standard polar protic solvent',
    subtitleZh: '分子量 46.07 g/mol · 常見極性質子溶劑',
    keywords: ['ethanol', 'c2h5oh', 'solvent', 'alcohol', '乙醇', '溶劑', '化學式'],
    markdown: '$\\mathrm{C_2H_5OH}$',
    wordHtml: 'C<sub>2</sub>H<sub>5</sub>OH',
    slideText: 'C₂H₅OH',
    previewDisplay: 'C₂H₅OH',
  },

  // ---- Greek Letters & Scientific Symbols ----
  {
    id: 'sym-ohm-rs',
    category: 'symbol',
    titleEn: 'Solution Resistance (Rₛ / Ω)',
    titleZh: '溶液阻抗符號 (Rₛ / Ω)',
    subtitleEn: 'High-frequency impedance intercept notation',
    subtitleZh: '交流阻抗高頻截距標記',
    keywords: ['ohm', 'rs', 'resistance', 'peis', '歐姆', '阻抗', '符號'],
    markdown: '$R_s = 1.00\\,\\Omega$',
    wordHtml: 'R<sub>s</sub> = 1.00 &Omega;',
    slideText: 'Rₛ = 1.00 Ω',
    previewDisplay: 'Rₛ = 1.00 Ω',
  },
  {
    id: 'sym-scan-rate',
    category: 'symbol',
    titleEn: 'Scan Rate Unit (mV s⁻¹)',
    titleZh: '掃描速率單位 (mV s⁻¹)',
    subtitleEn: 'IUPAC standard superscript unit format',
    subtitleZh: 'IUPAC 標準上標單位格式',
    keywords: ['mv', 'scan', 'rate', 'unit', '掃描速率', '單位'],
    markdown: '$10\\,\\text{mV s}^{-1}$',
    wordHtml: '10 mV s<sup>&minus;1</sup>',
    slideText: '10 mV s⁻¹',
    previewDisplay: '10 mV s⁻¹',
  },
  {
    id: 'sym-cap-unit',
    category: 'symbol',
    titleEn: 'Specific Capacitance Unit (F g⁻¹)',
    titleZh: '比電容單位 (F g⁻¹)',
    subtitleEn: 'Mass-normalized capacitance unit',
    subtitleZh: '質量比電容標準單位',
    keywords: ['f/g', 'fg', 'capacitance', 'unit', '比電容', '單位'],
    markdown: '$100.0\\,\\text{F g}^{-1}$',
    wordHtml: '100.0 F g<sup>&minus;1</sup>',
    slideText: '100.0 F g⁻¹',
    previewDisplay: '100.0 F g⁻¹',
  },
  {
    id: 'sym-pm-temp',
    category: 'symbol',
    titleEn: 'Temperature & Tolerance (± °C)',
    titleZh: '溫度與誤差符號 (25.0 ± 0.5 °C)',
    subtitleEn: 'Ambient laboratory condition notation',
    subtitleZh: '實驗室環境溫度與公差表示',
    keywords: ['temp', 'celsius', 'plusminus', '溫度', '誤差', '攝氏'],
    markdown: '25.0 ± 0.5 °C',
    wordHtml: '25.0 &plusmn; 0.5 &deg;C',
    slideText: '25.0 ± 0.5 °C',
    previewDisplay: '25.0 ± 0.5 °C',
  },
  {
    id: 'sym-greek-pack',
    category: 'symbol',
    titleEn: 'Common Greek & Arrow Symbols',
    titleZh: '常用希臘字母與反應箭頭',
    subtitleEn: 'α β γ Δ η θ λ μ ν σ Ω ⇌ → ±',
    subtitleZh: '快速插入常用科學希臘符號',
    keywords: ['greek', 'alpha', 'beta', 'theta', 'lambda', '希臘', '符號', '箭頭'],
    markdown: 'α, β, γ, Δ, η, θ, λ, μ, ν, σ, Ω, ⇌, →, ±',
    wordHtml: '&alpha;, &beta;, &gamma;, &Delta;, &eta;, &theta;, &lambda;, &mu;, &nu;, &sigma;, &Omega;, &#8652;, &rarr;, &plusmn;',
    slideText: 'α β γ Δ η θ λ μ ν σ Ω ⇌ → ±',
    previewDisplay: 'α β γ Δ η θ λ μ ν σ Ω ⇌ → ±',
  },

  // ---- Physical Constants & Reference Info ----
  {
    id: 'const-faraday',
    category: 'constant',
    titleEn: 'Faraday Constant (F)',
    titleZh: '法拉第常數 (F)',
    subtitleEn: '96485.3321 C mol⁻¹',
    subtitleZh: '電化學電荷常數 96485.33 C mol⁻¹',
    keywords: ['faraday', 'constant', 'charge', '法拉第', '常數', '電化學'],
    markdown: '$F = 96485.33\\,\\text{C mol}^{-1}$',
    wordHtml: 'F = 96485.33 C mol<sup>&minus;1</sup>',
    slideText: 'F = 96485.33 C mol⁻¹',
    previewDisplay: 'F = 96485.33 C mol⁻¹',
  },
  {
    id: 'const-gas',
    category: 'constant',
    titleEn: 'Ideal Gas Constant (R)',
    titleZh: '理想氣體常數 (R)',
    subtitleEn: '8.31446 J mol⁻¹ K⁻¹',
    subtitleZh: '熱力學氣體常數 8.3145 J mol⁻¹ K⁻¹',
    keywords: ['gas', 'constant', 'thermo', '理想氣體', '常數'],
    markdown: '$R = 8.3145\\,\\text{J mol}^{-1}\\text{K}^{-1}$',
    wordHtml: 'R = 8.3145 J mol<sup>&minus;1</sup> K<sup>&minus;1</sup>',
    slideText: 'R = 8.3145 J mol⁻¹ K⁻¹',
    previewDisplay: 'R = 8.3145 J mol⁻¹ K⁻¹',
  },
  {
    id: 'const-cu-kalpha',
    category: 'constant',
    titleEn: 'Cu Kα X-Ray Wavelength (λ)',
    titleZh: '銅靶 X 光波長 (Cu Kα)',
    subtitleEn: '1.5406 Å (XRD standard source)',
    subtitleZh: 'XRD 常用標準光源波長 1.5406 Å',
    keywords: ['xray', 'xrd', 'cu', 'wavelength', '銅靶', '波長', '常數'],
    markdown: '$\\lambda_{\\text{Cu K}\\alpha} = 1.5406\\,\\text{\\AA}$',
    wordHtml: '&lambda;<sub>Cu K&alpha;</sub> = 1.5406 &Aring;',
    slideText: 'λ(Cu Kα) = 1.5406 Å',
    previewDisplay: 'λ(Cu Kα) = 1.5406 Å',
  },
  {
    id: 'const-boltzmann',
    category: 'constant',
    titleEn: 'Boltzmann Constant (k_B)',
    titleZh: '波茲曼常數 (k_B)',
    subtitleEn: '1.380649 × 10⁻²³ J K⁻¹',
    subtitleZh: '統計力學熱能常數',
    keywords: ['boltzmann', 'kb', 'constant', '波茲曼', '常數'],
    markdown: '$k_B = 1.3806\\times 10^{-23}\\,\\text{J K}^{-1}$',
    wordHtml: 'k<sub>B</sub> = 1.3806 &times; 10<sup>&minus;23</sup> J K<sup>&minus;1</sup>',
    slideText: 'k_B = 1.3806 × 10⁻²³ J K⁻¹',
    previewDisplay: 'k_B = 1.3806 × 10⁻²³ J K⁻¹',
  },

  // ---- Structured Lab Templates ----
  {
    id: 'tpl-table-3col',
    category: 'template',
    titleEn: '3-Column Measurement Table',
    titleZh: '三欄實驗數據對照表',
    subtitleEn: 'Sample / Metric / Uncertainty',
    subtitleZh: '樣品編號／量測值／誤差表',
    keywords: ['table', 'data', 'grid', '表格', '數據', '對照'],
    markdown:
      '| Group | Metric | Uncertainty |\n| --- | --- | --- |\n| Group A | 100.0 | ± 1.0% |\n| Control | 95.0 | ± 1.2% |',
    wordHtml:
      '<table><thead><tr><th>Group</th><th>Metric</th><th>Uncertainty</th></tr></thead><tbody><tr><td>Group A</td><td>100.0</td><td>&plusmn; 1.0%</td></tr><tr><td>Control</td><td>95.0</td><td>&plusmn; 1.2%</td></tr></tbody></table>',
    slideText: 'Group A: 100.0 (±1.0%)\nControl: 95.0 (±1.2%)',
    previewDisplay: '⊞ Group | Metric | Uncertainty',
  },
  {
    id: 'tpl-callout-obs',
    category: 'template',
    titleEn: 'Experiment Observation Callout',
    titleZh: '實驗觀察重點提示框',
    subtitleEn: 'Highlighted bench observation block',
    subtitleZh: '醒目實驗室觀察紀錄區塊',
    keywords: ['callout', 'observation', 'note', '觀察', '重點', '提示框'],
    markdown: '[!OBSERVATION] Electrolyte remained clear with zero gas evolution after 50 cycles at 25 °C.',
    wordHtml:
      '<blockquote style="border-left:4px solid #0284c7;background:#f0f9ff;padding:8px 12px;margin:10px 0;"><strong>[OBSERVATION]</strong> Electrolyte remained clear with zero gas evolution after 50 cycles at 25 &deg;C.</blockquote>',
    slideText: '[OBSERVATION] Zero gas evolution after 50 cycles at 25 °C',
    previewDisplay: '[OBSERVATION] Highlighted callout',
  },
  {
    id: 'tpl-checklist',
    category: 'template',
    titleEn: 'Pre-Run Calibration Checklist',
    titleZh: '實驗前校正檢核清單',
    subtitleEn: 'Interactive markdown checkboxes',
    subtitleZh: '可勾選實驗室待辦檢核表',
    keywords: ['checklist', 'todo', 'task', '清單', '待辦', '檢核'],
    markdown:
      '- [ ] Weigh active electrode mass ($m \\pm 0.01\\,\\text{mg}$)\n- [ ] Purge Ar gas for 15 min\n- [ ] Record OCV stability (< 1 mV/min)',
    wordHtml:
      '<ul><li>&#9744; Weigh active electrode mass (m &plusmn; 0.01 mg)</li><li>&#9744; Purge Ar gas for 15 min</li><li>&#9744; Record OCV stability (&lt; 1 mV/min)</li></ul>',
    slideText: '☐ Weigh active mass\n☐ Purge Ar 15 min\n☐ Verify OCV stability',
    previewDisplay: '☑ Weigh mass · Purge Ar · Verify OCV',
  },
];

export function searchScientificCatalog(
  query: string,
  category: ScientificCategoryId = 'all'
): ScientificSnippetItem[] {
  const q = query.trim().toLowerCase();
  const base =
    category === 'all'
      ? SCIENTIFIC_INSERT_CATALOG
      : SCIENTIFIC_INSERT_CATALOG.filter((item) => item.category === category);

  if (!q) return base;

  return base
    .map((item) => {
      const hay = [
        item.titleEn,
        item.titleZh,
        item.subtitleEn,
        item.subtitleZh,
        item.previewDisplay,
        item.markdown,
        ...item.keywords,
      ]
        .join(' ')
        .toLowerCase();

      if (!hay.includes(q)) return null;
      let score = 1;
      if (item.titleZh.toLowerCase().includes(q) || item.titleEn.toLowerCase().includes(q)) {
        score += 5;
      }
      if (item.keywords.some((k) => k.toLowerCase().startsWith(q))) {
        score += 4;
      }
      if (item.previewDisplay.toLowerCase().includes(q)) {
        score += 2;
      }
      return { item, score };
    })
    .filter((entry): entry is { item: ScientificSnippetItem; score: number } => entry !== null)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

// ============================================================================
// Custom Chemical Formula Formatter (e.g. "Fe(NO3)3·9H2O" -> HTML / LaTeX / Unicode)
// ============================================================================

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
};

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
};

function toUnicodeSub(str: string): string {
  return str
    .split('')
    .map((ch) => SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

function toUnicodeSup(str: string): string {
  return str
    .split('')
    .map((ch) => SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

export function formatChemFormulaToLatex(rawFormula: string): string {
  const cleaned = rawFormula.trim();
  if (!cleaned) return '';
  // Convert trailing charge like Fe3+ or SO4^2- and stoichiometric digits after element/)
  let body = cleaned
    .replace(/\*/g, '\\cdot ')
    .replace(/·/g, '\\cdot ')
    .replace(/\s*(?:<->|<=>)\s*/g, ' \\rightleftharpoons ')
    .replace(/\s*->\s*/g, ' \\rightarrow ');

  // Convert explicit ^charge first, e.g. ^2+, ^2-, ^+, ^-
  body = body.replace(/\^([0-9]*[+-])/g, '^{$1}');
  // Convert stoichiometric subscripts after element symbol or closing paren/bracket
  body = body.replace(/([A-Za-z\)\]])(\d+)/g, '$1_{$2}');
  return `$\\mathrm{${body}}$`;
}

export function formatChemFormulaToHtml(rawFormula: string): string {
  const cleaned = rawFormula
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  if (!cleaned) return '';
  return cleaned
    .replace(/\*/g, '&middot;')
    .replace(/·/g, '&middot;')
    .replace(/\s*(?:&lt;-&gt;|&lt;=&gt;)\s*/g, ' &#8652; ')
    .replace(/\s*-&gt;\s*/g, ' &rarr; ')
    .replace(/\^([0-9]*[+-])/g, '<sup>$1</sup>')
    .replace(/([A-Za-z\)\]])(\d+)/g, '$1<sub>$2</sub>');
}

export function formatChemFormulaToUnicode(rawFormula: string): string {
  const cleaned = rawFormula.trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\*/g, '·')
    .replace(/\s*(?:<->|<=>)\s*/g, ' ⇌ ')
    .replace(/\s*->\s*/g, ' → ')
    .replace(/\^([0-9]*[+-])/g, (_m, g1: string) => toUnicodeSup(g1))
    .replace(/([A-Za-z\)\]])(\d+)/g, (_m, g1: string, g2: string) => `${g1}${toUnicodeSub(g2)}`);
}

// ============================================================================
// Readable Math/LaTeX Visual Formatter (Transforms raw TeX into crisp math text)
// ============================================================================

function unwrapLatexCommands(input: string, commands: string[]): string {
  let result = input;
  let changed = true;
  let guard = 0;
  while (changed && guard < 12) {
    changed = false;
    guard += 1;
    for (const cmd of commands) {
      const token = `\\${cmd}{`;
      const idx = result.indexOf(token);
      if (idx === -1) continue;
      let depth = 1;
      let i = idx + token.length;
      while (i < result.length && depth > 0) {
        if (result[i] === '{') depth += 1;
        else if (result[i] === '}') depth -= 1;
        i += 1;
      }
      if (depth === 0) {
        const inner = result.slice(idx + token.length, i - 1);
        result = result.slice(0, idx) + inner + result.slice(i);
        changed = true;
        break;
      }
    }
  }
  return result;
}

export function formatLatexForReadableRender(tex: string): string {
  let out = tex.trim();
  // Unwrap \mathrm{...}, \text{...}, \textbf{...} safely even with nested _{...} / ^{...} braces
  out = unwrapLatexCommands(out, ['mathrm', 'text', 'textbf']);
  // Fractions \frac{a}{b} -> (a) / (b) or a / b
  out = out.replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, (_m, a: string, b: string) => {
    const cleanA = a.length > 4 && a.includes(' ') ? `(${a})` : a;
    const cleanB = b.length > 4 && b.includes(' ') ? `(${b})` : b;
    return `${cleanA} / ${cleanB}`;
  });
  // Greek letters & operators
  const replacements: [RegExp, string][] = [
    [/\^\{\\circ\}|\^\\circ/g, '°'],
    [/\\(ln|log|sin|cos|tan|exp|max|min|lim)\b/g, ' $1'],
    [/\\Delta\b/g, 'Δ'],
    [/\\Omega\b/g, 'Ω'],
    [/\\alpha\b/g, 'α'],
    [/\\beta\b/g, 'β'],
    [/\\gamma\b/g, 'γ'],
    [/\\delta\b/g, 'δ'],
    [/\\varepsilon\b|\\epsilon\b/g, 'ε'],
    [/\\eta\b/g, 'η'],
    [/\\theta\b/g, 'θ'],
    [/\\lambda\b/g, 'λ'],
    [/\\mu\b/g, 'μ'],
    [/\\nu\b/g, 'ν'],
    [/\\pi\b/g, 'π'],
    [/\\sigma\b/g, 'σ'],
    [/\\circ\b/g, '°'],
    [/\\AA\b/g, 'Å'],
    [/\\times\b/g, '×'],
    [/\\cdot\b/g, '·'],
    [/\\pm\b/g, '±'],
    [/\\leq\b/g, '≤'],
    [/\\geq\b/g, '≥'],
    [/\\approx\b/g, '≈'],
    [/\\int\b/g, '∫'],
    [/\\sqrt\{([^}]+)\}/g, '√($1)'],
    [/\\rightleftharpoons\b/g, '⇌'],
    [/\\rightarrow\b|\\to\b/g, '→'],
    [/\\left\b|\\right\b/g, ''],
    [/\\,|\\;|\\ /g, ' '],
  ];
  for (const [rx, rep] of replacements) {
    out = out.replace(rx, rep);
  }
  // Subscripts & superscripts
  out = out.replace(/\^\{([^}]+)\}/g, (_m, g: string) => toUnicodeSup(g));
  out = out.replace(/\^([0-9+-])/g, (_m, g: string) => toUnicodeSup(g));
  out = out.replace(/_\{([^}]+)\}/g, (_m, g: string) => toUnicodeSub(g));
  out = out.replace(/_([0-9])/g, (_m, g: string) => toUnicodeSub(g));
  return out.replace(/\s{2,}/g, ' ').trim();
}

// ============================================================================
// Cursor & Selection-Aware Markdown Toolbar Action Engine
// ============================================================================

export type MarkdownToolbarAction =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'codeblock'
  | 'ul'
  | 'ol'
  | 'task'
  | 'quote'
  | 'callout'
  | 'table'
  | 'hr'
  | 'math_inline'
  | 'math_block'
  | 'wikilink';

export function applyMarkdownToolbarAction(
  source: string,
  selStart: number,
  selEnd: number,
  action: MarkdownToolbarAction
): { nextText: string; nextStart: number; nextEnd: number } {
  const start = Math.max(0, Math.min(source.length, selStart));
  const end = Math.max(start, Math.min(source.length, selEnd));
  const before = source.slice(0, start);
  const selected = source.slice(start, end);
  const after = source.slice(end);

  const wrap = (left: string, right: string, placeholder: string) => {
    const inner = selected || placeholder;
    const nextText = `${before}${left}${inner}${right}${after}`;
    return {
      nextText,
      nextStart: before.length + left.length,
      nextEnd: before.length + left.length + inner.length,
    };
  };

  const prefixBlock = (prefix: string, placeholder: string) => {
    const needLeadingNl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
    const inner = selected || placeholder;
    const nextText = `${before}${needLeadingNl}${prefix}${inner}${after}`;
    const pos = before.length + needLeadingNl.length + prefix.length;
    return { nextText, nextStart: pos, nextEnd: pos + inner.length };
  };

  switch (action) {
    case 'bold':
      return wrap('**', '**', 'Bold Text');
    case 'italic':
      return wrap('*', '*', 'Italic Text');
    case 'strike':
      return wrap('~~', '~~', 'Strikethrough');
    case 'code':
      return wrap('`', '`', 'code');
    case 'math_inline':
      return wrap('$', '$', 'E = mc^2');
    case 'wikilink':
      return wrap('[[', ']]', 'SampleA_PEIS.mpr');
    case 'h1':
      return prefixBlock('# ', 'Heading 1');
    case 'h2':
      return prefixBlock('## ', 'Heading 2');
    case 'h3':
      return prefixBlock('### ', 'Heading 3');
    case 'ul':
      return prefixBlock('- ', 'List item');
    case 'ol':
      return prefixBlock('1. ', 'Numbered step');
    case 'task':
      return prefixBlock('- [ ] ', 'Lab verification item');
    case 'quote':
      return prefixBlock('> ', 'Reference quote');
    case 'callout':
      return prefixBlock('[!CONCLUSION] ', 'Key experimental finding.');
    case 'math_block': {
      const needNl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const inner = selected || 'i(V) = k_1 \\nu + k_2 \\nu^{1/2}';
      const ins = `${needNl}$$\n${inner}\n$$\n`;
      const pos = before.length + needNl.length + 3;
      return { nextText: `${before}${ins}${after}`, nextStart: pos, nextEnd: pos + inner.length };
    }
    case 'codeblock': {
      const needNl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const inner = selected || 'import numpy as np\nprint("LabFlow")';
      const ins = `${needNl}\`\`\`python\n${inner}\n\`\`\`\n`;
      const pos = before.length + needNl.length + 10;
      return { nextText: `${before}${ins}${after}`, nextStart: pos, nextEnd: pos + inner.length };
    }
    case 'table': {
      const needNl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const tbl =
        '| Parameter | Value | Unit |\n| --- | --- | --- |\n| Active Mass | 1.50 | mg |\n';
      const pos = before.length + needNl.length;
      return {
        nextText: `${before}${needNl}${tbl}${after}`,
        nextStart: pos,
        nextEnd: pos + tbl.length,
      };
    }
    case 'hr': {
      const needNl = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
      const ins = `${needNl}\n---\n\n`;
      const pos = before.length + ins.length;
      return { nextText: `${before}${ins}${after}`, nextStart: pos, nextEnd: pos };
    }
  }
}
