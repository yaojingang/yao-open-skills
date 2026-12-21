const STOP = new Set(('的 了 和 是 在 我 你 他 她 它 们 这 那 有 也 就 都 而 及 与 或 一个 一下 这个 那个 然后 可以 需要 进行 什么 怎么 如何 因为 所以 但是 如果 没有 不是 还是 就是 以及 对于 关于 通过 目前 现在 已经 还有 一些 这些 那些 这样 那样 时候 的话 对吧 比如 等等 包括 形成 基于 帮我 我们 你们 他们 自己 一版 一份 一种 哪些 这里 那里 可能 应该 直接 其中 之后 之前 同时 并且 或者 非常 比较 更加 能够 是否 以下 以上 进行 相关 里面 上面 下面 看看 一起 起来 出来 过来 不要 不用 只是 只有 还要 要求 来说 来讲 去做 这种 那种 多个 每个 各个 各种 整个 所有 任何 其他 另外 首先 最后 继续 开始 完成 使用 看到 知道 觉得 认为 希望 想要 事情 东西 地方 情况 方面 部分 内容 问题 方式 结果 ' +
  'the and for with that this you are was not but have has from can will your all any our out use one two get got its it\'s into then than them they what when where which who how why does did done just like make made also more most some such only over very been being about after before there here would could should each other http https www com src true false null undefined const let var function return import export class new div span').split(/\s+/));

for (const w of '那么 或者是 它的 也可以 都可以 自行 对应 一轮 它是 他的 端的 第二个 第三 这么 也是 都是 一套 更多 相应 按照 根据 结合 类似 增加 不同 发现 找到 since view read rev user tab request content 第一 第二 一定 还需 而且 例如 其实 的是 是不是 有没有 能不能 一点 一样 这是 那就 就可以 才能 之类 当中 左右 大概 主要 重新 下来 上去 进去 回来 过去 已有 现有 所以说 也就是 是一个 的一个 这一个 这一版 这一块 这块 那块 哪个 多少 怎么样 为什么 然后呢 需求呢 等等等'.split(' ')) STOP.add(w);

const TASK_TYPES = [['调研分析', /调研|研究|分析|对比|竞品|报告|白皮书|research/i], ['方案设计', /方案|设计|架构|规划|完善|梳理|想法|需求/], ['原型界面', /原型|页面|UI|界面|HTML|样式|视觉|前端|交互/i], ['功能开发', /开发|实现|增加|新增|接口|API|后台|功能|代码|模块/i], ['调试修复', /修复|bug|报错|错误|问题|失败|不对|fix|review|检查|审查/i], ['部署运维', /部署|启动|安装|配置|本地|运行|docker|端口|环境/i], ['内容文档', /文档|PPT|视频|文章|文案|写一|总结|说明|培训|课程/i]];
const seg = new Intl.Segmenter('zh', { granularity: 'word' });

function cleanPrompt(t) {
  return t
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, ' ')
    .replace(/<(command-[a-z-]+|local-command-[a-z-]+|task-notification|side-sessions-event|ci-monitor-event)[^>]*>[\s\S]*?<\/\1>/g, ' ')
    .replace(/<\/?pasted_content[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\/~][\w\-.\/]+\.\w+/g, ' ')
    .trim();
}

function collectKeywords(text, counts) {
  for (const s of seg.segment(text.slice(0, 6000))) {
    if (!s.isWordLike) continue;
    let w = s.segment.trim();
    if (/^[\d.,%]+$/.test(w)) continue;
    const isAscii = /^[\x00-\x7f]+$/.test(w);
    if (isAscii) { if (w.length < 3 || w.length > 24) continue; w = w.length <= 4 ? w.toUpperCase() : w.toLowerCase(); }
    else if ([...w].length < 2) continue;
    if (STOP.has(w.toLowerCase())) continue;
    counts[w] = (counts[w] || 0) + 1;
  }
}


export { cleanPrompt, collectKeywords, TASK_TYPES };
