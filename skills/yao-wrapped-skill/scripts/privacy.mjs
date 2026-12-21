// Collapse project identifiers before writing data or embedding an older export.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const common = new Set(('设计 开发 系统 后台 生成 数据 方案 逻辑 页面 功能 前端 交互 业务 分析 研究 调研 报告 文档 产品 代码 客户 品牌 公司 用户 管理 需求 目标 计划 修改 优化 调整 完善 增加 新增 更新 检查 删除 编辑 处理 执行 完成 验证 迭代 发布 版本 修复 测试 部署 接口 工具 任务 项目 模型 能力 输出 输入 本地 配置 环境 服务 内容 文章 图片 视频 表格 运营 财务 组织 流程 团队 演示 分配 模块 进度 监控 平台 体验 详情 操作 指标 原型 知识 搜索 监测 营销 诊断 规则 自动 自动化 文件 批量 排版 布局 安装 优先 继续 描述 整合 新建 员工 组件 会议 标题 复制 启动 教程 侧边 核心 对话 应用 信息 地址 域名 路径 登录 界面 风格 官网 样式 形式 导出 权限 总结 周报 梳理 规划 文案 资源 记录 思考 效果 设计师 搜集 新闻 日志 算法 细节 全部 跟进 建议 结论 方案 竞品 主题 异常 任务 质量 表单 定义 细化 图表 查询 账号 列表 新增 创建 查看 标签 入口 智能 反馈 方式 素材 颜色 选择 空间 导入 结构 统计 策略 关键 命令 日期 时间 区域 文字 视觉 切换 表现 思路 价值 标准 输出 分类 搜索 内容 变化 案例 样例 加入 文本 客服 使用 项目 配色 课件 导航 渠道 目录 展示 说明 训练 课程 学习 网页 图标 封面 论文 评估 评审 记录 进展 需求 优先级 实现 网站 阅读 总体 查看 创作 专业 打开 你好 年度 机器人 智能体 提示 关键词 结果 agent agents skill skills api geo seo css html python code design model review test search plan debug fix data tests build research markdown ppt pdf json sql update ui ux workflow web page browser cli git node tool tools prompt system javascript typescript server client').split(/\s+/));
const canonical=x=>String(x).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const known=x=>x&&x!=='目录未标明';

// Unknown identifiers can encode the workspace, client or script name.
const vocabulary = {
  tools: ['其他工具', 'exec js wait sleep read_file write_file edit_file run_command update_focus view_file list_dir grep_search search_web view_file_outline view_code_item write_to_file replace_file_content multi_replace_file_content find_by_name command_status send_command_input notify_user task_boundary read bash edit write multiedit glob grep ls webfetch websearch agent skill task todowrite todoread notebookedit askuserquestion exitplanmode enterplanmode taskcreate tasklist taskget taskupdate taskoutput killbash toolsearch sendmessage apply_patch exec_command write_stdin view_image spawn_agent send_message wait_agent list_agents update_plan upload_file search open click screenshot web.run browser_subagent codebase_search read_url_content'.split(' ')],
  bashCmds: ['其他命令', 'git gh ls pwd cd cat sed grep rg ag awk find head tail sort xargs uniq cut echo printf date sleep touch export mkdir rm mv cp chmod stat du df wc env source test file which type command read dirname basename diff tar zip unzip gzip rsync ssh scp curl wget ping ps kill lsof open osascript pbcopy pbpaste bash sh zsh fish python python3 pip pip3 uv uvx pipx pytest ruby java javac go cargo rustc gcc clang make cmake brew node bun deno npm npx pnpm yarn tsc vite eslint docker kubectl jq sqlite3 codex opencode claude gemini ffmpeg magick convert'.split(' ')],
  skills: ['自定义技能', 'pdf docx xlsx pptx dataviz claude-api skill-creator skill-installer frontend-design webapp-testing imagegen'.split(' ')],
  mcpServers: ['其他连接器', 'chrome-devtools playwright node_repl claude_browser ccd_turn ccd_view terminal filesystem github slack context7 browser'.split(' ')],
  subagentTypes: ['其他代理', '通用 explore plan general-purpose general oracle web-fetch worker default explorer code-reviewer'.split(' ')],
  langs: ['其他文件', 'javascript typescript html css markdown python yaml json rust php shell go java sql ruby swift kotlin dart scala vue jsx tsx c c++ c# sass scss less xml bash text latex r lua perl toml svg react .php .sql .md .jsx .tsx .swift .rs .json .scss .yaml .vue .svg .txt .sh .html .css .go .java .py .ts .js .xml .toml .yml .png .jpg .pdf .csv'.split(' ')],
};
function grouped(entries, key, sensitive) {
  const [other, safe]=vocabulary[key], totals=new Map();
  for(const [label, n] of entries){
    const name=safe.includes(String(label).toLowerCase())&&!sensitive(label)?label:other;
    totals.set(name,(totals.get(name)||0)+n);
  }
  return [...totals].sort((a,b)=>b[1]-a[1]);
}

function projectStats(rows, sets) {
  const list=rows.filter(p=>known(p.name));
  const bins=[1,2,4,8,15,31].map((lo,i,a)=>({lo,hi:a[i+1]||Infinity,count:0}));
  const monthly={};
  for(const p of list){
    const days=new Set(p.days||sets.flatMap(m=>Object.hasOwn(m,p.name)?m[p.name]:[]));
    const bin=bins.find(b=>b.lo<=days.size&&days.size<b.hi);
    if(bin)bin.count++;
    for(const month of new Set([...days].map(d=>d.slice(0,7))))monthly[month]=(monthly[month]||0)+1;
  }
  return {count:list.length,bins:bins.map(b=>b.count),monthly};
}

export function protect(data) {
  const sources=(data.meta??={}).sources||[];
  const groups=[data,...sources];
  const names=new Set();
  for(const g of groups){
    for(const p of g.projects||[])if(known(p.name))names.add(canonical(p.name));
    for(const name of Object.keys(g.detail?.projectDays||{}))if(known(name))names.add(canonical(name));
    for(const k of ['sessionList','topSessions'])for(const s of (g.detail||g)[k]||[])if(known(s.project))names.add(canonical(s.project));
  }
  const fragments=[...names].filter(n=>n.length>=4);
  const sensitive=x=>{
    const word=canonical(x);
    return names.has(word)||fragments.some(n=>word.includes(n));
  };
  const safeTerm=x=>common.has(String(x).toLowerCase())&&!sensitive(x);
  const sets=sources.map(s=>s.detail?.projectDays||{});
  for(const g of groups){
    const d=g.detail||g;
    if(Array.isArray(g.projects)){
      g.projectStats=projectStats(g.projects,g===data?sets:[d.projectDays||{}]);
      delete g.projects;
    }
    delete d.projectDays;
    delete d.projectSessions;
    for(const key of ['sessionList','topSessions']){
      for(const s of d[key]||[]){
        delete s.project;
        delete s.title;
        if(s.model&&sensitive(s.model))s.model='模型未标明';
      }
    }
    if(d.terms?.words)d.terms.words=d.terms.words.filter(([w])=>safeTerm(w));
    if(g.keywords)g.keywords=g.keywords.filter(k=>safeTerm(k.name));
    for(const key of Object.keys(vocabulary)){
      if(Array.isArray(g[key])){
        const pairs=g[key].map(v=>[v.name,v.value]);
        g[key]=grouped(pairs,key,sensitive).map(([name,value])=>({name,value}));
      }
      const obj=d.hist?.[key];
      if(obj)d.hist[key]=Object.fromEntries(grouped(Object.entries(obj),key,sensitive));
    }
    const renameModel=m=>sensitive(m)?'模型未标明':m;
    if(g.models){
      const models=new Map();
      for(const m of g.models){
        const name=renameModel(m.name);
        if(!models.has(name))models.set(name,{...m,name});
        else for(const [k,v] of Object.entries(m))if(typeof v==='number')models.get(name)[k]=(models.get(name)[k]||0)+v;
      }
      g.models=[...models.values()].sort((a,b)=>b.tokens-a.tokens);
    }
    for(const obj of [...(g.daily||[]).map(day=>day.models),...Object.values(g.modelByMonth||{}),d.modelUsage]){
      if(!obj)continue;
      for(const [k,v] of Object.entries(obj)){
        if(renameModel(k)===k)continue;
        if(typeof v==='number')obj['模型未标明']=(obj['模型未标明']||0)+v;
        else for(const [field,n] of Object.entries(v)){
          const dest=obj['模型未标明']??={};
          dest[field]=(dest[field]||0)+n;
        }
        delete obj[k];
      }
    }
  }
  delete data.meta.root;
  data.meta.projectPrivacy='aggregate-only';
  return data;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  process.stdout.write(JSON.stringify(protect(JSON.parse(fs.readFileSync(0,'utf8')))));
}
