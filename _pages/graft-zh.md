---
title: "LLM 的内部知识结构理解和数据筛选（面向中期训练）（GRAFT）"
date: 2026-12-03
permalink: /posts/2026/12/graft/zh/
graft_article: true
lang: zh-CN
translation_lang: en
translation_url: /posts/2026/12/graft/
---

## 前言
{: #motivation }

目前市面上有不少llm的解释性方法，主要流程基本都是算logits在各个神经元上的作用。其中一种比较主流的方法是SAE (sparse auto encode) 方法（[1](https://proceedings.iclr.cc/paper_files/paper/2024/hash/1fa1ab11f4bd5f94b2ec20e794dbfa3b-Abstract-Conference.html)），这个方法后续经过改进，成为transcoder（[2](https://arxiv.org/abs/2406.11944)），然后被利用于查找llm内部推理回路的方法（[3](https://transformer-circuits.pub/2025/attribution-graphs/methods.html)、[4](https://transformer-circuits.pub/2025/attribution-graphs/biology.html)）。这个方法给了我们一个启示，llm的mlp up projection拥有很强的信息存储能力，因为SAE主要就是在这一层上做的自回归。另一个发现是这个llm具有从左往右的信息聚合功能，因此在后排token对应的mlp projection的位置上应该是包含了当前序列的前段信息。但是这种解释性方法有一个极大的问题就是需要有额外的大量数据来train额外的SAE模块或者用额外数据来计算logit对当前mlp信息的扰动，因此，我们思考的点是，如果我们认为mlp projection module存储了足量的知识，那么我们是否可以用知识的视角来补全llm的信息。基于这个想法，我们探索了llm内部隐空间的形式和知识定义，以及利用知识的数据筛选方法，之后也探索了一些图像上是否存在相似的token理解。

## LLM基于隐空间的理解
{: #latent-knowledge }

我们认为LLM的推理空间是在一个非常大的空间里找到一个路径（[5](https://arxiv.org/abs/2506.05744)），这个路径最终会让llm指向正确或者错误的答案。这个空间我们定义为latent knowledge space，即llm内部的知识可以组织为一个可被刻画的空间。如果考虑一个模型中可以有多个路径，那么这些多个路径可以拼成一个图，我们就可以间接通过这个图的分析来理解llm推理的隐空间性质了。

用这个视角，我们就把llm的推理能力变成了隐空间的路径搜索能力，那么推理能力就变成了三个子问题：1. 如何将知识和隐空间建立联系（即显示数据和隐式表征联系）2. LLM是否能在推理空间里找到正确的路径；3. LLM是否具备推理所需要的路径。

### 知识和隐空间的关系

首先，知识这个词对于LLM来说是比较空的，目前没有一个有效的方法能将LLM内部的neuron和外部data构成的知识结构能直接联系，并且我们之前也发现过data structure和LLM用来推理的structure差异是非常大的（[6](https://arxiv.org/abs/2510.08613)）。那么我们应该重新来定义一下对于LLM什么叫做knowledge。从人类视角来看，knowledge graph是一种很直观的体现（[7](https://arxiv.org/abs/1612.03975)），所谓knowledge应当是不同实体之间能建立联系，这些实体关系的总和定义了当前实体的意义（即人的本质是所有社会关系的总和）。那么对于LLM的隐空间来说，我们需要定义的是两件事，一个是节点是什么，一个是关系是什么。

#### 节点是什么

节点可以是一个实体的语义，不过在之前的llm circuit分析研究中，会发现随着llm层数的叠加，语义会逐渐向后面的token聚集，也就是说，当我们真正要开始在llm内部分析实体关系的时候，可能语义信息早就漂移到后面的token上去了（[4](https://transformer-circuits.pub/2025/attribution-graphs/biology.html)、[6](https://arxiv.org/abs/2510.08613)）。因此，用句号和逗号所在位置的隐状态来表征句子或分句的语义是合理的。已有工作发现，逗号等标点的表征可以保留相当多的前文信息（[12](https://aclanthology.org/2025.findings-naacl.432/)）。我们之前的电路分析也发现，句号等 token 可以在推理过程中聚合来自多个位置的信息（[6](https://arxiv.org/abs/2510.08613)）。

文本边界也可以帮助划分推理图中的步骤。例如，一种方法按换行划分推理步骤，对每一步的平均隐状态做聚类来构图（[5](https://arxiv.org/abs/2506.05744)）。另一种方法利用句号和换行等线索初步切分推理文本，再识别更细的节点并建立语篇图（[13](https://aclanthology.org/2026.emnlp-main.670/)）。

但是这里我们可以再进一步思考，llm在pretrain阶段是不会有人教他句号逗号是来分割句子的，那么为什么这些special token可以承担语义信息的功能？我们在之前的工作中讨论过如果数据分布呈现一些性质（[8](https://proceedings.mlr.press/v306/dai26k.html)），如一个token的前端信息组合非常丰富，那么当前token大概率会被视作一个关键节点用来收集前序信息。因此我们重新定义了diversity score这个指标对语料中的token进行评估，主要表达形式是

{% include graft-math.html key="diversity" label="前序 token 多样性" %}

其中，历史窗口为：

{% include graft-math.html key="window" label="历史窗口" %}

我们的初版里是直接采用的W=1其实就可以了，找到的token其实也是句号逗号这些标点，要是简单起见的话可以直接使用。

确定token以后就可以把语料往llm里扔了，然后就可以直接取这些token的mlp up proj的表征当做当前句子的语义表征了。

#### 边（关系）是什么

人类在写作的时候经常会被强调上下文要有关联，每句话的逻辑是应该环环相扣的，因此，如果llm能顺利组织这些逻辑，那么也应当被论证上下文是有关联的。那么我们可以直接定义这个逻辑关系是cos similarity。即两个special token的mlp up proj有强cos similarity，那么我们可以认为llm已经知道这两句话的联系了，反之，llm不知道这个逻辑关系。在实际实践中用cos similarity大于0.7 就可以用了。

### LLM子空间的知识使用分析

定义好了子空间的关系以后我们就可以来探索一些事情了，比如LLM到底是如何在内部探索知识的。考虑到思维逻辑一般是一个树状的结构，所以思考路线其实是从一个父节点延伸到子节点的有向无环图，因此我们重新定义了这个思考路径里的分枝结构。

{% include graft-figure.html file="reasoning-paths.jpg" id="figure-1" width="800" height="476" alt="隐空间中的推理路径" caption="正确和错误的推理路径在多个隐子空间中分岔。" %}

在子空间里只需要考虑degree structure就够了，因为既然是模型自己吐出来的路径就不咋可能两个句子在llm自己的认知里毫无关联。

{% include graft-math.html key="branch-fraction" label="分枝比例" %}

通过这个方法我们可以了解模型的两个层面，一个是搜素空间的大小，如果BF值小，那就意味着这个搜索树的分值少，因此可扩展路径就小；反之，如果BF值大，那么这个搜索空间就大，意味着可能有更多的路径。这个式子这样写还有一个好处是支持GPU的矩阵运算，可以拉高gpu利用率，而传统的path相关的如最短路径啥的则很难高效利用gpu。这为后续大规模数据筛选留下了一个比较好的基础。以Qwen3.5-2B-Instruct为例，我们在MMLU dev的题目上跑了10轮，其中有对有错，得到这个图：

{% include graft-figure.html file="branch-fraction-by-layer.png" id="figure-2" width="1740" height="1080" alt="Qwen3.5-2B 各层 BF 均值与答对次数" caption="Qwen3.5-2B-Instruct 在 MMLU dev 上的逐层 BF 均值，按十次运行中的答对次数分组。" %}

这个图说了两件事，一个是如果模型总是答对或者笃信的相信自己的错误答案，整个reasoning过程并不会有太多不一样的岔路，反之，如果是摇摆不定的情况，如错误正确回答都比较均衡的情况下，BF在中间层反而比较高。另一方面，BF值在中间层会比较显著，在两端都会趋近1，不太具有辨识能力。

## 基于知识的数据筛选方法探索
{: #data-selection }

### 算法设计思路

之前的分析是基于模型已经学习到了知识，再分析已经学到了的知识会产生怎样的空间，如果这个空间模型是已经具备了的，那么其实是不需要通过continual train来把这个知识空间做出来的了。所以我们需要的数据，实际上就是llm建立不了子空间的知识结构，然后我们的training阶段把这个不存在的空间构建出来。因此，对于候选数据来说，我们需要的是低BF值的数据。因为这些数据在llm里可能上下文联系不紧密，或者甚至有孤立的语义，llm并不能把语义联系起来。

在刚才的分析里，我们看到了模型是会依赖中间层的，但问题是到底哪层最好用其实是并不清楚的，所以我们设置了voting layer的机制，如果n层layer满足条件，我们才会认为数据值得学习。在真实实践时候，推荐关闭后面一些层数的投票裁决权，因为这个部分可能是Instruct相关的空间，对知识补充本身没有关系。

整个算法流程如图所示：

{% include graft-figure.html file="selection-workflow.jpg" id="figure-3" width="804" height="344" alt="GRAFT 从抽样、验证参数到全量筛选的流程" caption="GRAFT 先抽取子集，验证图结构分数和投票参数，再对候选池进行全量打分与筛选。" %}

### 实验效果
{: #results }

我们这里以Nemotron-Specialized-v1.2为基本池子，用这个方法来筛数据，base模型采用qwen模型，实验效果在下面。总的来说，我们的方法还是比较有效的

{% include graft-results.html dataset="three_billion" caption="表 1．SmolLM2-1.7B 与 Qwen2.5-3B 注入 3B tokens 后的结果。Macro 是十个任务的算术平均。粗体和下划线分别标出各模型的最佳和次佳结果。" %}

{% include graft-results.html dataset="one_billion" caption="表 2．Qwen3-8B 注入 1B tokens 后的结果。Δ Base 是相对基础模型的 Macro 变化。粗体和下划线分别标出最佳和次佳结果。" %}

另外我们这里探讨一下训练以后模型的分析，这里只说一些个人感觉有意思的点：

#### 1. 知识是怎么被联系的

以CPT训练前和训练后为例，指定物理领域的domain信息。我们将出现高频实词的句子聚合成一些节点，然后计算这些句子在qwen2.5-3B中间层（23层）的cos。可以看出，模型对于语义的理解是处于扩展状态的。

{% include graft-figure.html file="knowledge-graph.png" id="figure-6" width="1800" height="600" alt="CPT 前后物理概念的连接" caption="CPT 前后的物理领域知识图。橙色边表示新增的连接。" %}

#### 2. 中间层的有效性验证

查看最后用layer voting的方法选择的有效数据，发现对于qwen模型来说有效数据会在中间层，并且如果只采用一些特定中间层进行数据筛选也能有一定效果，会比选用两端的层筛的覆盖率更广一些

{% include graft-figure.html file="layer-votes.png" id="figure-7" width="1542" height="1235" alt="按层和投票次数划分的低 BF 命中率" caption="在不同总投票数下，各层的低 BF 命中率。" %}

{% include graft-figure.html file="layer-accuracy.png" id="figure-8" width="2400" height="1800" alt="使用第 10、20、22 或 30 层筛选的数据训练后的任务准确率" caption="仅使用单层筛选数据时的下游任务准确率。" %}

需要注意的是，在我们后期的实验里，我们发现在后端的层会和数据的格式有关，因此如果是模型已经学习到了一部分数据以后，想重复训练同批数据的话，建议不要将后层纳入可以投票的决策层（如对于qwen2.5-3B来说，就是25层以后）

#### 3. 参数如何选择

我们实验发现最好的选择可能是voting数量在中间的那部分数据，大概是下面这张图的左上部分区间：

{% include graft-figure.html file="parameter-sweep.png" id="figure-9" width="2520" height="2520" alt="按 BF 区间和投票次数绘制的准确率热图" caption="参数扫描比较不同 BF 区间和投票次数。图中每组最多使用 0.1B tokens，原文同时建议有条件时用 1B tokens 做小试。" %}

如果太靠右下方可能会直接训崩。这个图是用的1B数据训练的，如果资源充足的情况下可以用1B进行小试，这样可以避开让模型断崖式下降的数据。另外我们发现数据顺序也是会有影响的。如果一开始就用了比较低质量的数据，后面就算再用高质量数据也很难再拉回来了。

{% include graft-figure.html file="accuracy-shift.png" id="figure-10" width="2233" height="2222" alt="追加 1B tokens 训练前后的任务得分" caption="首次注入 1B tokens 与再追加 1B tokens 后的基准得分。" %}

## VLM隐空间图像和文本的联系探索
{: #vision-language }

我们也考虑图像层面是否可以和文本一样可以用类似的思路进行探索，但总体而言还是有不少瓶颈的。我们首先探讨一下是否可以像文本那样来定义image token。在定义文本的特殊token时候采用的是previous token diversity的思路来定义的，因此在图像上我们尝试采用相似的方法来查看图像是否也具备这样的性质。因此，我们的出发点是看单张图片的image token是否会包含足够强烈的语义信息，足以去区分图像label。在token diversity 区分之前，由于image token embedding是一组连续值，所以这里要先做一步clustering，整个公式是这个样子

{% include graft-math.html key="image-counts" label="图像 token 前序聚类计数" %}

这里M指聚类数量，W指使用的当前token的前n个token。

实验中，我们用CARIF为目标，尝试用qwen3.5-9B、27B和Gemma4-31B来看image token信息，我们比较2点，一个是这个image token是否能覆盖数据集里尽可能多的token，模拟句号逗号在文本中有大规模使用的情况，另一个是比较这些token信息是否充足，足以有有效信息当做feature直接做图像分类任务，这里我们展示了top 1-30 diversity的image token 和top 90-120的差异。

{% include graft-figure.html file="image-token-coverage.jpg" id="figure-11" width="888" height="792" alt="CIFAR-100 上不同图像 token 多样性设置的覆盖率和准确率差异" caption="在 CIFAR-100 上改变前序窗口和聚类数时的覆盖率及准确率差异。" %}

{% include graft-figure.html file="image-token-classification.png" id="figure-12" width="3264" height="2112" alt="CIFAR-100 上排名 1–30 和 91–120 的图像 token 簇的线性探测准确率" caption="按前序多样性比较排名 1–30 和 91–120 的 token 簇特征在 CIFAR-100 上的测试准确率。" %}

这个实验说明了两件事，一个是图像的image token确实能存一些信息，但相对文本来说，又不会那么显著，但又确实存在这个现象。另一方面，图像的token更取决于模型自己的VIT结构，这个结构如果不一样可能最后的结果会非常不同。

但是image token 仍然是一个值得探索的方向，我们会在后期继续分析。

## 总结
{: #conclusion }

总的来说，这个方法是一次有趣的尝试，我们重新定义了llm中知识的模式，并在开源数据集上取得了一定效果，但同时，我们也发现了这个方法的一些局限性，如，最后几层layer不能参与决策，但具体哪些层可能会和模型本身有关，以及整个模型是怎么被train的有关，因此方法还不够稳定，还需要额外的分析，在实际使用的时候可以尝试小规模验证+大规模刷分。另外我们的建边方法也是很简单的，但实际上语义对齐不见得是cos这么简单的形式，可以尝试一下其他的方法。

## 参考文献
{: #references }

1. Robert Huben, Hoagy Cunningham, Logan Smith, Aidan Ewart, and Lee Sharkey. (2024). [Sparse Autoencoders Find Highly Interpretable Features in Language Models](https://proceedings.iclr.cc/paper_files/paper/2024/hash/1fa1ab11f4bd5f94b2ec20e794dbfa3b-Abstract-Conference.html). ICLR 2024.
2. Jacob Dunefsky, Philippe Chlenski, and Neel Nanda. (2024). [Transcoders Find Interpretable LLM Feature Circuits](https://arxiv.org/abs/2406.11944). NeurIPS 2024, 37: 24375–24410.
3. Emmanuel Ameisen et al. (2025). [Circuit Tracing: Revealing Computational Graphs in Language Models](https://transformer-circuits.pub/2025/attribution-graphs/methods.html). Transformer Circuits Thread.
4. Jack Lindsey et al. (2025). [On the Biology of a Large Language Model](https://transformer-circuits.pub/2025/attribution-graphs/biology.html). Transformer Circuits Thread.
5. Gouki Minegishi, Hiroki Furuta, Takeshi Kojima, Yusuke Iwasawa, and Yutaka Matsuo. (2025). [Topology of Reasoning: Understanding Large Reasoning Models through Reasoning Graph Properties](https://arxiv.org/abs/2506.05744). NeurIPS 2025, 38: 13907–13938.
6. Xinnan Dai et al. (2025). [GraphGhost: Tracing Structures Behind Large Language Models](https://arxiv.org/abs/2510.08613). arXiv:2510.08613.
7. Robyn Speer, Joshua Chin, and Catherine Havasi. (2017). [ConceptNet 5.5: An Open Multilingual Graph of General Knowledge](https://arxiv.org/abs/1612.03975). AAAI 2017, 31(1).
8. Xinnan Dai, Kai Yang, Cheng Luo, Shenglai Zeng, Kai Guo, and Jiliang Tang. (2026). [When Do Hallucinations Arise? A Graph Perspective on the Evolution of Path Reuse and Path Compression](https://proceedings.mlr.press/v306/dai26k.html). ICML 2026, PMLR 306: 22617–22632.
9. Minyoung Huh, Brian Cheung, Tongzhou Wang, and Phillip Isola. (2024). [Position: The Platonic Representation Hypothesis](https://proceedings.mlr.press/v235/huh24a.html). ICML 2024, PMLR 235: 20617–20642.
10. Wes Gurnee et al. (2026). [Verbalizable Representations Form a Global Workspace in Language Models](https://transformer-circuits.pub/2026/workspace/). Transformer Circuits Thread.
11. Ross Murphy and Gabriel Brostow. (2026). [The Platonic Representation Hypothesis in Jacobian-Space: Language and Vision Models Agree Approximately Up to a Rotation](https://arxiv.org/abs/2611.33304). arXiv:2611.33304.
12. Anton Razzhigaev et al. (2025). [LLM-Microscope: Uncovering the Hidden Role of Punctuation in Context Memory of Transformers](https://aclanthology.org/2025.findings-naacl.432/). Findings of NAACL 2025, 7772–7779.
13. Jinu Lee et al. (2026). [ReasoningFlow: Discourse Structures for Understanding LLM Reasoning Traces](https://aclanthology.org/2026.emnlp-main.670/). EMNLP 2026, 15430–15463.
