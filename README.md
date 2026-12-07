# 植生前沿 · PlantBiotech Daily

以 **Nature Biotechnology (NBT)** 与 **Plant Biotechnology Journal (PBJ)** 为核心主刊，搭配 **Nature Plants、Molecular Plant、The Plant Cell、New Phytologist、Plant Physiology、Plant Communications、JIPB** 等植物学 TOP 期刊的**公众号式每日论文推送网页工具**。

## 核心功能

1. **公众号式每日精读推送**：头条大图深度精读 + 次条精选列表，含「一句话看懂」「研究背景」「核心发现」「育种与应用前景」及原文 DOI 直达链接。
2. **零成本每日自动抓取**：纯 Python 标准库编写（无需 `pip install` 第三方包），直连 **PubMed E-utilities + Crossref API**，按 ISSN 自动抓取最新上线论文，并对 NBT 等综合期刊执行植物生物技术词库精准过滤。
3. **可选大模型自动生成中文公众号精读**：配置任意 OpenAI 兼容接口（DeepSeek / OpenAI / 通义千问 / Gemini）即可全自动撰写中文解读；未配置时自动降级为结构化英文摘要卡片。
4. **多端推送与导出**：自动生成静态网页（`web/`）、RSS 订阅源（`web/feed.xml`）、公众号推文草稿（`digests/YYYY-MM-DD.md`），并支持飞书 / 钉钉 / 微信 Webhook 每日定时提醒。

## 快速使用

### 1. 本地抓取最新论文并生成今日推送

```bash
# 拉取最近 14 天 9 大顶刊的植物生技论文
python3 scripts/fetch_papers.py --days 14 --limit-per-journal 6 --use-crossref --out data/raw_latest.json

# 生成新一期每日推送、更新 RSS 和公众号 Markdown（可选配置大模型 API）
# export LLM_API_KEY="sk-..."
# export LLM_BASE_URL="https://api.deepseek.com/v1"
# export LLM_MODEL="deepseek-chat"
python3 scripts/build_daily_issue.py --raw data/raw_latest.json --max-articles 5
```

### 2. 开启每天早上 08:00 免费自动推送（GitHub Pages）

1. 将本目录推送到你自己的 GitHub 仓库；
2. 在仓库 `Settings -> Pages` 中将 Source 设为 **GitHub Actions**；
3. （可选）在 `Settings -> Secrets and variables -> Actions` 中添加：
   - `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`：开启每天自动 AI 中文精读；
   - `WEBHOOK_URL`：配置飞书 / 钉钉群机器人 Webhook，每天早上自动收到推送提醒。
4. `.github/workflows/daily-push.yml` 将在每天北京时间 **08:00** 自动抓新论文、生成新一期精读并更新线上网页！

## 目录结构

```text
plant-biotech-daily/
├── config/journals.json              # 9 大期刊 ISSN、权重、植物词库与 6 大赛道配置
├── scripts/fetch_papers.py           # PubMed + Crossref 实时论文抓取与相关性打分脚本
├── scripts/build_daily_issue.py      # 每日期号构建、LLM 精读、RSS & 公众号 Markdown 导出
├── .github/workflows/daily-push.yml  # 每日 08:00 自动抓取 + 部署 GitHub Pages 工作流
├── digests/                          # 每日生成的公众号推文 Markdown 草稿
└── web/                              # 纯静态网页版前端（零构建依赖，可直接部署）
    ├── index.html
    ├── styles.css
    ├── app.js
    ├── feed.xml                      # RSS 2.0 订阅源
    └── data/issues.json              # 每日推送数据文件
```
