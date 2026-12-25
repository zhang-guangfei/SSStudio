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
        if ($reader.GetString($typeDef.Name) -notin @('FaceShapeIdx','BodyShapeIdx')) {continue}
        $typeName=Get-InteropTypeLabel $typeHandle
        if ($typeName -notmatch '^ChaFileDefine\.(Face|Body)ShapeIdx$') {continue}
        $part=$Matches[1]
        foreach($fieldHandle in $typeDef.GetFields()) {
            $field=$reader.GetFieldDefinition($fieldHandle)
            if (-not $field.Attributes.HasFlag([Reflection.FieldAttributes]::Literal)) {continue}
            $key=$reader.GetString($field.Name)
            $value=$reader.GetConstant($field.GetDefaultValue())
            $index=[BitConverter]::ToInt32($reader.GetBlobBytes($value.Value),0)
            [PSCustomObject]@{
                enum=$typeName
                index=$index
                name=$key
                candidate_field="HumanData.Custom.$part.shapeValue$part[$index]"
                candidate_setter="Human$part.SetShape${part}Value"
            }
        }
    }
} finally {
    if ($null -ne $pe) {$pe.Dispose()}
    $stream.Dispose()
}
