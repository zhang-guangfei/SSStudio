#Requires -Version 7.0
<#
.SYNOPSIS
  只读扫描既有 IL2CPP 互操作程序集，按功能域整理顶层类型及代表性成员名。
.EXAMPLE
  pwsh -NoProfile -File ./Export-Modules.ps1 -Root 'E:\ILLGAMES\SamabakeScramble'
.NOTES
  只访问 PE 元数据，不加载目标程序集，不读取方法体，不运行游戏，不联网。
  默认将结果写入本脚本上一级的 data/modules.json。可用 -OutputPath 指向不同文件。
#>
[CmdletBinding()]
param(
    [string]$Root='E:\ILLGAMES\SamabakeScramble',
    [string]$OutputPath=(Join-Path $PSScriptRoot '../data/modules.json')
)
$ErrorActionPreference='Stop'
$rootPath=(Get-Item -LiteralPath $Root).FullName
$outFile=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
if ($outFile.StartsWith($rootPath.TrimEnd('\','/') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw '请把输出文件放在游戏目录之外。'
}
$relativeInterop='BepInEx/SamabakeScramble/interop'
$files='Assembly-CSharp.dll','IL.dll','Assembly-CSharp-firstpass.dll'

# 这里的分类、描述和选取规则为人工判断。输出的数量、标识符和成员均来自本次扫描。
# 每行依次为域 ID、中文标题、职责解释、若干候选证据。
# 证据格式为 命名空间.类型|方法列表|属性列表，仅列出 PE 中匹配的名称，不解析实现。
$catalog=@(
    ,@('core','启动与全局管理','启动组件、场景切换、标题菜单，以及游戏和全局设置入口。',@(
        'GameSetup.Setup|InitializeBeforeSceneLoad InstantiateRequireComponents CreateDialog'
        'SceneNames||Init Logo ADV Title CustomScene Simulation ConvertHumanDataScene EntryHandleName NetworkCheck Uploader Downloader'
        'InitScene|Awake Start'
        'LogoScene|Start'
        'Manager.Scene|LoadReserveAsync LoadSceneAsync UnloadSceneAsync ReloadAsync|BaseScene ActiveScene NowSceneNames'
        'Manager.GameSystem|InitializeBeforeSceneLoad WaitUntilSetup LoadVersion SetLanguage|GameVersion'
        'Manager.Game|GotoTitle NewGame Load|globalData saveData Charas AICharas'
        'SV.Title.TitleScene|GotoSimulationScene GotoCustomScene GotoNetworkScene OnStart OnLoad OnOption'
    ))
    ,@('simulation','日常模拟与角色登记','按星期和时段组织行动、早晚事件、个人房间、角色登记与换装选择。',@(
        'SV.SimulationScene|Initialize UpdateActionScene MorningRoomProc|mapID'
        'Manager.SimulationManager|LoadWeekInfo AILoadAll GetNextTimeZoneShift GetNowTimeZone GetSameRoomMembers GetHFromADVCamera|Mode TableWeek'
        'SV.EntryScene.CharaEntry|Open Entry SetPlayer Close'
        'SV.MyRoomScene.MyRoom|Open SetWeekText OnNextObservable'
        'SV.CharaSelectScene.CharaSelect|Open GetStatusActor'
        'SV.CoordeSelectScene.CoordeSelect|Open Change CreateHiPoly DeleteHiPoly'
        'SV.MorningEventManager|Judge ConditionsJudge'
        'SV.NightEventManager|Judge ConditionsJudge'
        'SV.GlobalListLoad|LoadJobNames LoadTimezoneTrainingData LoadCostData'
    ))
    ,@('ai','行为决策与关系','行为树、个体行动、互动条件、好感、关系判定和关系图。',@(
        'SV.BehaviorTreeCtrl|GetBehaviorTree ChangeMode GetNowTask'
        'SV.SVBehaviorTree|CreateAIBehaviorManager EnableBehavior'
        'SV.ThinkingManager|LoadCourseOfAction LoadInterpersonalChoice LoadTraining LoadChangeOfClothes'
        'SV.Chara.AI|CreateAsync Replace LoadAnimator ChangeNowCoordinate'
        'SV.GameChara|FindCharaAI FindCharaActor SetPlayer GetAI'
        'SV.RelationshipManager|GetRelationshipInfoParam LoadCombinationList Calc'
        'SV.FavourableImpressionManager|LoadCorrectionList NormalJudge DayEnd'
        'SV.CorrelationDiagramScene.CorrelationDiagram|Open GetFormatRelationship GetAffinity'
    ))
    ,@('map','地图与导航','地图选择、地点切换、场景碰撞、路径、移动点及环境配置。',@(
        'Manager.MapManager|LoadMapInfo LoadNavMeshInfo LoadCollisionAndPointAsync ChangeMap GetJobMap IsRoomMap|MapID NavMeshInfoTable'
        'SV.MapSelectScene.MapSelect|Open GetRootData'
        'SV.MapMoveUI|SetMoveButtonAction SetPCActionButton'
        'SV.SVRichAI|OnPathComplete ClampToNavmesh GetRemainingPath|reachedDestination'
    ))
    ,@('talk','互动与会话任务','调度玩家和 NPC 的对话任务，处理到达、取消、角色精度切换与剧情衔接。',@(
        'Manager.TalkManager|SetTask GetTask AllCancelAsync IsAllTaskEnd|Tasks'
        'SV.Talk.TalkTaskBase|Action IsSameMapArrival LoadHighPoly ADVStartInPlayer ContactFinishMemoryUpdate'
        'SV.Talk.PCActiveTalkTask|Start Action End Cancel'
        'SV.Talk.NPCTalkTask|Action CreateADVAssetName AfterAction'
        'SV.YesNoJudgeManager|Judge InterventionJudge'
    ))
    ,@('adv','剧情脚本与命令','ADV 剧情、文本、选项、镜头、角色和声音命令。ADV.Commands 下的跨域命令统一归此。',@(
        'ADV.ADVScene|Init ADVCameraSetting ADVCharaSetting'
        'ADV.ADVManager|InitADV OpenADVAsync CloseADV InsertADV'
        'ADV.Program|ScenarioBundle FindADVBundleFilePath Open'
        'ADV.ADVLoader|LoadCommandKeyTableFromADV LoadCommandKeyTable'
        'ADV.TextScenario|LoadFile SearchTagJumpOrOpenFile ChoicesInit VoicePlayAsync RequestNextLine'
        'ADV.CommandController|AddChara SetObject RestoreCameraPosition'
    ))
    ,@('h','H 场景与动作状态','独立的场景控制、动作状态、配置表、角色同步及专用界面。场景控制类型不等同于一个独立场景文件。',@(
        'SV.H.HScene|Create Initialize SyncAnimation SwapActor ChangePosture End'
        'SV.H.HSceneList|Load GetAnimationInfo GetLightInfo'
        'SV.H.Motion.Base.Controller|GetStateControllers StateChanged OnClothesChanged'
        'SV.H.HSceneEvaluation|Load Result Simulation GetPoint'
    ))
    ,@('creator','角色创作与卡片管理','角色编辑器、简易设定、融合、搭配复制、撤销、拍摄和卡片转换。',@(
        'CharacterCreation.HumanCustom|LoadChara EntryUndo CaptureAsync UpdateUI|Human HumanData EditHumanData'
        'CharacterCreation.UI.FusionV2Edit|GetShapeLerpValue GetLerpColor'
        'CharacterCreation.UI.CustomCharaFile|ChangeLoadMode ChangeSaveMode OverwriteCharaFileWithCapture'
        'CharacterCreation.UI.CustomCoordinateFile|CreateCoordinateFile OutputPngFile'
        'SV.ConvertHumanDataScene|ConvertCharaAsync ConvertCoordeAsync'
    ))
    ,@('character','角色数据与运行时','角色及穿搭数据、模型实例、骨骼变形、纹理合成与换装。包含共用的表情、视线和骨骼工具。',@(
        'Character.Human|Create CreateLowPoly CreateCustom ReloadCoordinate'
        'Character.HumanData|LoadCharaFile SaveCharaFile ToBytes|Custom Coordinates Parameter'
        'Character.HumanDataCoordinate|SaveFile LoadFile|Hair Clothes Accessory FaceMakeup BodyMakeup'
        'Character.HumanFace|SetShapeFaceValue'
        'Character.HumanBody|SetShapeBodyValue'
        'Character.HumanCloth|ChangeClothesTop UpdateAlphaMask'
        'ILLGames.Unity.ShapeInfoBase|GetDstBoneInfo ChangeValue'
        'Character.CustomTextureCreate|RebuildTextureAndSetMaterial'
    ))
    ,@('save','世界与全局存档','全局进度、世界时间、参与角色、存档槽与自动保存。单人角色卡的编解码归角色运行时。',@(
        'SaveData.GlobalData|Save Load ComplementWithVersion|UnlockedHelpStates IsEntryTutorial'
        'SaveData.WorldData|Save Load GetWorldTime ComplementWithVersion|Charas WorldTime Week Day'
        'SaveData.Actor|GetBytes SetBytes ChaFileUpdate'
        'SV.SaveLoadScene.SaveLoad|Open AutoSave Save Load OnUpdateThumb'
        'SaveAssist.AssetBundleAssist|Save Load'
    ))
    ,@('assets','资源包与配置表','资源清单、变体、依赖加载与卸载，以及表格和角色目录查询。',@(
        'AssetBundleManager|ManifestAdd LoadDependenciesAsync LoadAssetAsync LoadLevelAsync UnloadBundleAndDependencies'
        'AssetBundleData|LoadBundleAsync GetAssetAsync UnloadBundle'
        'CommonLib|GetAssetBundleNameListFromPath LoadAssetAsync'
        'ILLGames.Serialization.TableData`1|LoadListAllAsync VerifyBundle GetCategoryInfo GetInfo'
        'Character.ChaListControl|GetListInfo GetFilePath LoadListInfoAll'
    ))
    ,@('network','网络与内容分享','连接检查、上传和下载界面，含角色与场景两个分支。未访问远端服务。',@(
        'Network.Check.NetworkCheckScene|Start CheckNetworkAsync'
        'Network.Uploader.UploadScene|Start'
        'Network.Uploader.Chara.UpUIControl|LoadHumanData ChangeUploadData'
        'Network.Uploader.Scene.UpUIControl|CaptureAsync ChangeUploadData'
        'Network.Downloader.DownloadScene|Start'
        'Network.Downloader.Chara.DownUIControl|UpdateSearchList SaveDownloadFile'
        'Network.Downloader.Scene.DownUIControl|UpdateSearchList SaveDownloadFile'
    ))
    ,@('presentation','视听、镜头与截图','相机堆叠、声音与语音、转场、动画、截图和后处理控制。',@(
        'Manager.CameraStack|SetCameraStack SetPostEffect'
        'Manager.Sound|PlayBGM PlayAsync CreateCache'
        'Manager.Voice|OncePlayCharaAsync PlayAsync ReleaseCache|LipSyncTargets'
        'GameScreenShot|Capture UnityCapture'
        'ILLGames.Unity.Component.ScreenshotHandlerURP|OnEndCameraRendering'
    ))
    ,@('ui','通用界面、配置与本地化','选项、语言切换、文本与字体绑定、文件列表和可复用控件。各玩法专用界面随其功能域统计。',@(
        'Manager.Config|InitializeBeforeSceneLoad Load Reset|CameraData GraphicData SoundData'
        'SV.Config.ConfigWindow|Setup Reload ReloadLanguage'
        'Localize.Translate.Manager|SetLanguage LoadUIBinder BindFont GetScenarioCharaName'
        'SceneAssist.PointerAction|OnPointerClick OnPointerEnter'
    ))
    ,@('serializers','序列化适配器','独立统计 MessagePack 格式化器、解析器和少量 MemoryPack 适配器，减少重复模式对业务域的干扰。',@(
        'MessagePack.Formatters.SaveData.WorldDataFormatter|Serialize Deserialize GetSpan_WorldTime'
        'MessagePack.Formatters.Character.HumanDataFaceFormatter|Serialize Deserialize GetSpan_shapeValueFace'
        'MessagePack.Resolvers.GeneratedResolver|GetFormatter'
        'ILLGames.Serialization.Entry|RegisterFormatter Serialize Deserialize'
    ))
    ,@('middleware','第三方组件与示例','按包名及类型名识别的通用组件、图表示例、效果和 firstpass 程序集。不能据此判断实际启用。',@(
        'RootMotion.FinalIK.FullBodyBipedIK|SetReferences GetIKSolver'
        'SensorToolkit.Sensor|GetDetected GetVisibility'
        'Funly.SkyStudio.TimeOfDayController|UpdateSkyForCurrentTime'
        'DynamicBone|SetupParticles UpdateDynamicBones'
    ))
    ,@('foundation','公共工具与未单列类型','对象池、集合、文件与线程工具、日志，以及没有足够证据细分的顶层类型。',@(
        'ILLGames.Recycling.ObjectPool`1|Rent Return PreloadAsync'
        'ILLGames.Unity.Threading.Tasks.UniTaskCancellationExtensions|GetCancellationTokenOnDisable'
        'ILLGames.IO.PngFile|GetPngSize SkipPng LoadPngBytes'
        'FolderManager|FolderSearch'
    ))
)

# 以“程序集 + 命名空间 + 顶层类型”为键。首个匹配生效，确保每项只统计一次。
function Get-ModuleDomain([string]$AssemblyName,[string]$TypeName) {
    if ($AssemblyName -eq 'Assembly-CSharp-firstpass.dll') {return 'middleware'}
    switch -CaseSensitive -Regex ($TypeName) {
        '^(MessagePack\.|ILLGames\.(MemoryPack\.|Serialize\.|Serialization\.(Entry|ElementData)$))' {return 'serializers'}
        '^(Network\.|ILLGames\.Network\.|Manager\.(DownloadInfo|ApplauseInfo)$)' {return 'network'}
        '^(GameSetup\.|Manager\.(Game|Scene|GameSystem|TermsOfServiceInfo)$|SV\.(Title|TOS)\.|(InitScene|LogoScene|SceneNames|TagName|GameSceneNode)$)' {return 'core'}
        '^(SaveData\.|SaveAssist\.|SV\.SaveLoadScene\.)' {return 'save'}
        '^(CharacterCreation\.|SV\.ConvertHumanDataScene$)' {return 'creator'}
        '^(ADV\.|ADVFade$)' {return 'adv'}
        '^(SV\.H\.|H\.|HScene|ActivateH|ChangeHItem|HExpGauge|ObiSiruPastInfo)' {return 'h'}
        '^(SVLibrary\.|AssetBundle|LoadedAssetBundle|CommonLib$|DigitalCraft\.AssetBundle|ILLGames\.(Serialization\.|Unity\.(BundleLib|Excel\.))|Character\.(ListInfo|ChaList)|ChaListDefine)' {return 'assets'}
        '^(Character\.|ChaLoad\.|Cha(Foreground|Hit|Accessory|File)|ILLGames\.(Rigging\.|Component\.Correct\.|Unity\.(Shape|AnimationKeyInfo\.|Morph|FBS|FaceBlendShape|AssignedAnotherWeights|Animations\.(Eye|EYE|Neck|NECK)))|OutputShape|MotionIKDataBinder|SkinnedCollisionHelper)' {return 'character'}
        '^(Manager\.MapManager$|SV\.(Map|NavMesh|StartMap|MovePointInfo|PointList|SVRich|SVNodeLink|SVRVO|SVTargetMove)|ILLGames\.AI\.|MapThumbnailScreenShot)' {return 'map'}
        '^(Manager\.TalkManager$|SV\.(Talk\.|YesNoJudgeManager$|\w+Answer$|AnswerBase|AnswerData|NpcVague|Command(UI|Button|Cost)))' {return 'talk'}
        '^(SVBehaviorManager$|SV\.(Chara\.|CorrelationDiagramScene\.|Behavior|Behaviour|SV|GameChara|Thinking|WitnessChara|Condition|Favourable|Relationship|Individuality|CommonCondition|Competition|NormalCondition|Reaction|Reacton|Success|ThatCondition|Quarrel|WhichCompetition|SensorNeck|Calc$))' {return 'ai'}
        '^(SV\.(Config\.|Additional\.|CommonUI\.|UI\.|Confirm|Help|Dialog|ExitDialog|Shortcut|Localize|ButtonLayout|CategoryButton|Inactive|LayoutOffset|UIPop|LWFade|Interactable|Scroll|RectTransform|CanvasGroup|SpriteCursor)|Manager\.(Config|LanguageSettingData)$|Localize|FileListUI\.|SceneAssist\.|DigitalCraft\.|GUITree\.|ILLGames\.(Unity\.UI\.|Component\.UI\.|Globalization\.|Config\.)|UI|ButtonSprite|RepeatButton|Popup|Toggle|GameCursor|FilterUnsupported|ImageSpriteSheet|TextSwitch|TypeFace|Typeface)' {return 'ui'}
        '^(Manager\.(CameraStack|AudioComponent\.|Sound$|Voice$)|SV\.(Atmosphere|Animation|LowpolyActionVoice|LowActionVoice|NPCHVoice|Sound|SystemSE|UsePlaySE|IUsePlaySE|BGM|FootStep|EnvSound)|Sound\.|ILLGames\.(Anime\.|Unity\.(Voice|Camera|Component\.(GameScreenShot|Screenshot|CrossFade|Fade|SceneFade|SimpleFade)|ScreenShot|SerialCapture|Elements\.EasyLoader\.|Animations\.))|BaseCamera|Camera|CollisionCamera|MayaCamera|Light|RenderCross|BaseRender|CrossFade|Fade|SceneFade|Screen|GameScreenShot|FaceScreenShot|Screenshot|SerialCapture|BGMLoader|ExternalAudio|WaveHeader|VoiceInfo|Sound|Mixer|Animator|Anime|Animation|MoviePlayer|MatAnm|TexAnm|SetRenderQueue|TransformTween|TimeDilation)' {return 'presentation'}
        '^(Manager\.SimulationManager$|SV\.|ProbabilityCalculation|NavMeshAgentControl)' {return 'simulation'}
        '^(PlanarReflections4\.|Obi\.|SensorToolkit\.|ReachableGames\.|KriptoFX\.|UTJ\.|ARYKEI\.|Funly\.|UnityEngine\.|ChartAndGraph\.|Beautify\.|ARPGFX\.|AmplifyColor|BehaviorDesigner\.|UIAnimatorCore\.|DynamicBone|BFX_|BarChart|barMaterial|BarRunChart|Graph|CandleChart|Marker|PyramidFeed|Radar|PieChart|pieLength|MixedCharts|StreamingGraph|WaveGraph|DemoReactivator|ViewerDemo|TransitionDemo|BaseStar|ModifySky)' {return 'middleware'}
        default {return 'foundation'}
    }
}

$domainTable=[ordered]@{}
$targets=@{}
foreach($config in $catalog) {
    $id=$config[0]
    $domainTable[$id]=[ordered]@{
        id=$id
        title=$config[1]
        summary=$config[2]
        count=0
        namespaceCount=0
        assemblyCounts=[ordered]@{}
        examples=@()
        evidence=@()
    }
    foreach ($candidate in $config[3]) {
        $fields=$candidate -split '\|'
        $targets[$fields[0]]=@{
            id=$id
            methods=@($fields[1] -split ' ' | Where-Object {$_})
            properties=@($fields[2] -split ' ' | Where-Object {$_})
        }
    }
}
$assemblies=[Collections.Generic.List[object]]::new()
$namespaces=[Collections.Generic.List[object]]::new()
$matched=@{}
$missing=[Collections.Generic.List[string]]::new()
foreach($file in $files) {
    $relativePath="$relativeInterop/$file"
    $path=Join-Path $rootPath $relativePath
    $stream=[IO.File]::OpenRead($path)
    $pe=$null
    try {
        $pe=[System.Reflection.PortableExecutable.PEReader]::new($stream,[System.Reflection.PortableExecutable.PEStreamOptions]::PrefetchMetadata)
        $reader=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
        $groups=[Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
        $nested=0
        $excluded=0
        $count=0
        foreach ($handle in $reader.TypeDefinitions) {
            $typeDef=$reader.GetTypeDefinition($handle)
            if ($typeDef.IsNested) {$nested++; continue}
            $ns=$reader.GetString($typeDef.Namespace)
            $simple=$reader.GetString($typeDef.Name)
            if ($simple -cmatch '^(<|__f__AnonymousType|_PrivateImplementationDetails_)' -or
                $ns -cin 'Il2CppMicrosoft.CodeAnalysis','Il2CppSystem.Runtime.CompilerServices') {$excluded++; continue}
            $full=if ($ns) {"$ns.$simple"} else {$simple}
            $domain=Get-ModuleDomain $file $full
            if (-not $domainTable.Contains($domain)) {throw "未知分类 $domain"}
            $count++
            $domainTable[$domain].count++
            $domainTable[$domain].assemblyCounts[$file]++
            $display=if($ns) {$ns} else {'(global)'}
            if (-not $groups.ContainsKey($display)) {
                $groups[$display]=[ordered]@{assembly=$file;namespace=$display;count=0;domainCounts=[ordered]@{};examples=@()}
            }
            $group=$groups[$display]
            $group.count++
            $group.domainCounts[$domain]++
            if($group.examples.Count -lt 4) {$group.examples+=$simple}
            if(-not $targets.ContainsKey($full)) {continue}
            $request=$targets[$full]
            if ($request.id -ne $domain) {throw "证据分类冲突 $full，期望 $($request.id)，实际 $domain"}
            $methodNames=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
            $propertyNames=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
            foreach ($mh in $typeDef.GetMethods()) {
                [void]$methodNames.Add($reader.GetString($reader.GetMethodDefinition($mh).Name))
            }
            foreach ($ph in $typeDef.GetProperties()) {
                [void]$propertyNames.Add($reader.GetString($reader.GetPropertyDefinition($ph).Name))
            }
            foreach ($n in $request.methods) {if(-not $methodNames.Contains($n)) {$missing.Add("$full.$n()")}}
            foreach ($n in $request.properties) {if(-not $propertyNames.Contains($n)) {$missing.Add("$full.$n")}}
            $matched[$full]=[ordered]@{
                type=$full
                assembly=$file
                methods=@($request.methods | Where-Object {$methodNames.Contains($_)})
                properties=@($request.properties | Where-Object {$propertyNames.Contains($_)})
            }
        }
        foreach ($group in ($groups.Values | Sort-Object -Property @{Expression={$_['namespace']}} -Culture en-US -CaseSensitive)) {
            $namespaces.Add($group)
            foreach($id in $group.domainCounts.Keys) {$domainTable[$id].namespaceCount++}
        }
        $refs=@(foreach ($r in $reader.AssemblyReferences) {$reader.GetString($reader.GetAssemblyReference($r).Name)})
        [array]::Sort($refs,[StringComparer]::Ordinal)
        $assemblies.Add([ordered]@{
            name=$file
            path=$relativePath
            sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
            count=$count
            namespaceCount=$groups.Count
            typeDefinitions=$reader.TypeDefinitions.Count
            nestedExcluded=$nested
            generatedExcluded=$excluded
            references=$refs
        })
        if ($reader.TypeDefinitions.Count -ne ($count+$nested+$excluded)) {throw "类型计数不一致 $file"}
    } finally {
        if ($null -ne $pe) {$pe.Dispose()}
        $stream.Dispose()
    }
}
foreach ($config in $catalog) {
    $domain=$domainTable[$config[0]]
    foreach ($candidate in $config[3]) {
        $name=($candidate -split '\|')[0]
        if ($matched.ContainsKey($name)) {
            $domain.evidence+=$matched[$name]
            if ($domain.examples.Count -lt 4) {$domain.examples+=$name}
        } else {$missing.Add($name)}
    }
}
$sum=0
foreach ($a in $assemblies) {$sum+=$a.count}
$domainSum=0
foreach ($d in $domainTable.Values) {$domainSum+=$d.count}
$namespaceSum=0
foreach ($nsGroup in $namespaces) {$namespaceSum+=$nsGroup.count}
if ($sum -ne $domainSum -or $sum -ne $namespaceSum) {throw '程序集、功能域和命名空间总数不一致。'}
$uniqueNs=[Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
foreach ($n in $namespaces) {[void]$uniqueNs.Add($n.namespace)}
$doc=[ordered]@{
    schemaVersion=1
    scope='读取三个现有互操作程序集的 PE 元数据。按程序集和命名空间分别统计顶层类型，包含类、接口、枚举、结构等。剔除嵌套类型、模块占位、匿名类型、私有实现容器和指定编译器辅助命名空间。'
    totals=[ordered]@{count=$sum;assemblyCount=$assemblies.Count;domainCount=$domainTable.Count;namespaceCount=$namespaces.Count;uniqueNamespaceCount=$uniqueNs.Count;evidenceTypeCount=$matched.Count}
    assemblies=$assemblies
    domains=@($domainTable.Values)
    namespaces=$namespaces
    unmatchedEvidence=$missing
    limitations=@(
        '功能域是基于名称和人工规则的互斥归类。类型数不能代表代码体积、开发工作量、运行开销或功能数量。'
        'namespaceCount 按程序集与命名空间的组合计数，(global) 表示没有命名空间。相同命名空间可以跨域，各域的 namespaceCount 不可相加。'
        '成员名仅证明静态声明存在。方法重载合并为同一名称，没有读取方法体或验证调用顺序、场景加载和网络可用性。'
        '程序集引用来自 AssemblyRef 表。出现引用不保证功能启用，缺少引用也不排除动态加载。未扫描其他库的类型。'
        '结果对应本机已有的互操作缓存，可能与当前原生程序或其他版本不完全匹配。unmatchedEvidence 列出与预设证据不同的名称。'
    )
}
[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($outFile))
$json=ConvertTo-Json -InputObject $doc -Depth 12
[IO.File]::WriteAllText($outFile, $json+"`n", [Text.UTF8Encoding]::new($false))
Write-Host "已输出 $outFile，共 $sum 个顶层类型，$($namespaces.Count) 个程序集与命名空间组合，$($matched.Count) 个证据类型。"
if ($missing.Count) {Write-Warning ("未匹配的证据名 " + ($missing -join ', '))}
