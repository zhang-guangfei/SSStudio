# PowerShell 7. Reads PE metadata without loading target assemblies or starting Unity.
param([string]$Root = 'E:\ILLGAMES\SamabakeScramble')
$ErrorActionPreference='Stop'
$interop = Join-Path $Root 'BepInEx\SamabakeScramble\interop'
$assembly = Join-Path $interop 'Assembly-CSharp.dll'
$stream = [IO.File]::OpenRead($assembly)
try {
    $pe=[System.Reflection.PortableExecutable.PEReader]::new($stream)
    $reader=[System.Reflection.Metadata.PEReaderExtensions]::GetMetadataReader($pe)
    function Get-InteropTypeLabel([System.Reflection.Metadata.TypeDefinitionHandle]$Handle) {
        $typeDef=$reader.GetTypeDefinition($Handle)
        $name=$reader.GetString($typeDef.Name)
        if ($typeDef.IsNested) { return (Get-InteropTypeLabel $typeDef.GetDeclaringType()) + '.' + $name }
        $ns=$reader.GetString($typeDef.Namespace)
        if ($ns) {return $ns+'.'+$name}
        return $name
    }
    foreach ($typeHandle in $reader.TypeDefinitions) {
        $typeDef=$reader.GetTypeDefinition($typeHandle)
        if ($reader.GetString($typeDef.Name) -notin @('FaceShapeIdx','BodyShapeIdx','ID','SrcName','DstName','CorrectKeyName','BoneName','HairKind','ClothesKind','CoordinateType','CategoryNo')) {continue}
        $typeName=Get-InteropTypeLabel $typeHandle
        if ($typeName -notmatch '^(ChaFileDefine\.((Face|Body)Shape(Idx|DummyDefine\.ID)|HairKind|ClothesKind|CoordinateType)|Character\.Shape(HeadInfoFemale\.BoneName|BodyInfoFemale\.(SrcName|DstName|CorrectKeyName))|CharacterCreation\.CategorySelectionTop\.CategoryNo)$') {continue}
        foreach ($fieldHandle in $typeDef.GetFields()) {
            $field=$reader.GetFieldDefinition($fieldHandle)
            if (-not $field.Attributes.HasFlag([Reflection.FieldAttributes]::Literal)) {continue}
            $key=$reader.GetString($field.Name)
            $value=$reader.GetConstant($field.GetDefaultValue())
            $blob=$reader.GetBlobBytes($value.Value)
            $number=switch ($value.TypeCode.ToString()) {
                'Int32' {[BitConverter]::ToInt32($blob,0)}
                'Byte' {[int]$blob[0]}
                'Int16' {[BitConverter]::ToInt16($blob,0)}
                default { throw "Check constant type $($value.TypeCode)" }
            }
            [PSCustomObject]@{enum=$typeName;index=$number;name=$key}
        }
    }
} finally {
    if ($null -ne $pe) {$pe.Dispose()}
    $stream.Dispose()
}
