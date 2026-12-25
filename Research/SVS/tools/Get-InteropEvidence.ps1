#Requires -Version 7.0
# Inspects existing PE metadata. Never loads or invokes the target assemblies.
param([string]$Root='E:\ILLGAMES\SamabakeScramble')
$ErrorActionPreference = 'Stop'
$directory = Join-Path $Root 'BepInEx\SamabakeScramble\interop'
$enums = 'CategoryNo','HairKind','ClothesKind','CoordinateType','ID','UseDynamicBoneType'
$types = 'HumanCustom','HumanFace','HumanBody','HumanHair','HumanCloth','HumanAccessory','HumanCoordinate',
         'HumanData','HumanDataCoordinate','HumanDataCustom','HumanDataCheck','HumanDataConvert','ChaListControl',
         'ShapeInfoBase','ShapeBodyInfoFemale','Controller','CustomTextureCreate','HumanGraphic','FusionV2Edit'
$methods = 'get_Human','get_HumanData','get_EditHumanData','EntryUndo','CaptureAsync','UpdateUI',
           'SetShapeFaceValue','SetShapeBodyValue','GetShapeBodyValue','ChangeHair','ChangeClothesTop',
           'ChangeAccessory','ChangeCoordinateTypeAndReload','GetListInfo','GetFilePath','LoadFromBytes',
           'LoadCharaFile','SaveCharaFile','ToBytes','IsRange','Convert','SaveFile','LoadFile','InitShapeInfoBase',
           'GetDstBoneInfo','ChangeValue','GetInfo','UpdateCorrect','UpdateAlphaMask','UpdateDentTexture',
           'SetFK','RebuildTextureAndSetMaterial','ChangeRampTexture','ChangeLineWidth','ChangeShadowDepth',
           'SetAccessoryFK','ChangeAccessoryPattern','GetShapeLerpValue','GetLerpColor',
           'get_Face','get_Body','get_Hair','get_Clothes','get_Accessory','get_FaceMakeup','get_BodyMakeup'
function Get-QualifiedTypeName([System.Reflection.Metadata.TypeDefinitionHandle]$Handle) {
    $def = $reader.GetTypeDefinition($Handle)
    $name = $reader.GetString($def.Name)
    if ($def.IsNested) {return (Get-QualifiedTypeName $def.GetDeclaringType()) + '.' + $name}
    $namespace = $reader.GetString($def.Namespace)
    if ($namespace) {return $namespace+'.'+$name}
    return $name
}
foreach ($file in 'Assembly-CSharp.dll','IL.dll') {
    $stream = [IO.File]::OpenRead((Join-Path $directory $file))
    try {
        $pe = [System.Reflection.PortableExecutable.PEReader]::new($stream)
        $reader = [System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
        foreach ($handle in $reader.TypeDefinitions) {
            $def = $reader.GetTypeDefinition($handle)
            $name = $reader.GetString($def.Name)
            if ($name -notin $enums -and $name -notin $types) {continue}
            $fullName = Get-QualifiedTypeName $handle
            if ($name -in $enums) {
                if ($fullName -notmatch '(CategorySelectionTop|ChaFileDefine|ShapeDummyDefine|Human\.UseDynamicBoneType)') {continue}
                $fields = foreach ($h in $def.GetFields()) {
                    $f = $reader.GetFieldDefinition($h)
                    if ($f.Attributes.HasFlag([Reflection.FieldAttributes]::Literal)) {$reader.GetString($f.Name)}
                }
                if ($fields) {"$file | $fullName | " + ($fields -join ', ')}
                continue
            }
            if ($name -eq 'Controller' -and $fullName -notmatch 'AnimationKeyInfo') {continue}
            foreach ($h in $def.GetMethods()) {
                $m = $reader.GetMethodDefinition($h)
                $label = $reader.GetString($m.Name)
                if ($label -notin $methods) {continue}
                $parameters = foreach ($p in $m.GetParameters()) {
                    $parameter = $reader.GetParameter($p)
                    if ($parameter.SequenceNumber -gt 0) {$reader.GetString($parameter.Name)}
                }
                "$file | $fullName | $label(" + ($parameters -join ', ') + ')'
            }
        }
    } finally {
        if ($null -ne $pe) {$pe.Dispose()}
        $stream.Dispose()
    }
}
