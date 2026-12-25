#Requires -Version 7.0
# 从既有互操作缓存读取 PE 元数据。Add-Type 只编译本文件中的签名解码器。
param(
    [string]$Root='E:\ILLGAMES\SamabakeScramble',
    [string]$OutFile=(Join-Path $PSScriptRoot '../data/api.json')
)
$ErrorActionPreference = 'Stop'
$outPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutFile)
$game = (Get-Item -LiteralPath $Root).FullName.TrimEnd('\') + '\'
if ($outPath.StartsWith($game,[StringComparison]::OrdinalIgnoreCase)) { throw '输出必须在游戏目录外' }
$dir = Join-Path $game 'BepInEx/SamabakeScramble/interop'
if (-not ('EditorSignature' -as [type])) {
Add-Type -ReferencedAssemblies System.Reflection.Metadata,System.Collections.Immutable,System.Linq,System.Collections,System.Text.RegularExpressions -TypeDefinition @'
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Text.RegularExpressions;
using System.Reflection.Metadata.Ecma335;

public class EditorSignature : ISignatureTypeProvider<string, object> {
    public string GetPrimitiveType(PrimitiveTypeCode code) => code.ToString();
    public string GetPointerType(string s) => s+"*";
    public string GetByReferenceType(string s) => s+"&";
    public string GetArrayType(string s, ArrayShape a) => s+"["+new string(',',a.Rank-1)+"]";
    public string GetSZArrayType(string s) => s+"[]";
    public string GetPinnedType(string s) => "pinned "+s;
    public string GetFunctionPointerType(MethodSignature<string> s) => "fnptr("+String.Join(", ",s.ParameterTypes)+"):"+s.ReturnType;
    public string GetGenericInstantiation(string s, ImmutableArray<string> a) => s+"<"+String.Join(", ",a)+">";
    public string GetGenericMethodParameter(object c, int i) => "!!"+i;
    public string GetGenericTypeParameter(object c, int i) => "!"+i;
    public string GetModifiedType(string m, string s, bool r) => s+(r?" modreq":" modopt")+"("+m+")";
    public string GetTypeFromDefinition(MetadataReader r, TypeDefinitionHandle h, byte k) {
        var d=r.GetTypeDefinition(h);
        var p=d.IsNested?GetTypeFromDefinition(r,d.GetDeclaringType(),0):r.GetString(d.Namespace);
        return (p==""?"":p+".")+r.GetString(d.Name);
    }
    public string GetTypeFromReference(MetadataReader r, TypeReferenceHandle h, byte k) {
        var d=r.GetTypeReference(h);
        var p=d.ResolutionScope.Kind==HandleKind.TypeReference?GetTypeFromReference(r,(TypeReferenceHandle)d.ResolutionScope,0):r.GetString(d.Namespace);
        return (p==""?"":p+".")+r.GetString(d.Name);
    }
    public string GetTypeFromSpecification(MetadataReader r, object c, TypeSpecificationHandle h, byte k) =>
        r.GetTypeSpecification(h).DecodeSignature(this,c);
    string Resolve(MetadataReader r, EntityHandle h) {
        if(h.IsNil) return null;
        switch(h.Kind) {
            case HandleKind.TypeDefinition: return GetTypeFromDefinition(r,(TypeDefinitionHandle)h,0);
            case HandleKind.TypeReference: return GetTypeFromReference(r,(TypeReferenceHandle)h,0);
            case HandleKind.TypeSpecification: return GetTypeFromSpecification(r,null,(TypeSpecificationHandle)h,0);
            default: throw new InvalidDataException(h.Kind.ToString());
        }
    }
    object ConstantValue(MetadataReader r, ConstantHandle h) {
        if(h.IsNil) return null;
        var c=r.GetConstant(h);
        return r.GetBlobReader(c.Value).ReadConstant(c.TypeCode);
    }
    public List<object> Read(string path) {
        var types=new List<object>();
        using(var stream=File.OpenRead(path))
        using(var pe=new PEReader(stream,PEStreamOptions.PrefetchMetadata)) {
            var r=pe.GetMetadataReader();
            foreach(var h in r.TypeDefinitions) {
                var d=r.GetTypeDefinition(h);
                string n=GetTypeFromDefinition(r,h,0);
                if(!Regex.IsMatch(n,@"^(CharacterCreation\.|Character\.|Cha(File|Accessory|List)Define(\.|$)|ILLGames.Unity\.(ShapeInfo|AnimationKeyInfo))")) continue;
                if(Regex.IsMatch(n,@"(MethodInfoStoreGeneric|CompilerGenerated|__|<|Formatter$|Comparer$|\._)")) continue;
                var p=new List<object>();
                var m=new List<object>();
                var f=new List<object>();
                foreach(var ph in d.GetProperties()) {
                    var q=r.GetPropertyDefinition(ph);
                    string name=r.GetString(q.Name);
                    if(name.EndsWith("_k__BackingField")) continue;
                    var a=q.GetAccessors();
                    var sig=q.DecodeSignature(this,null);
                    p.Add(new {name,type=sig.ReturnType,access=(a.Getter.IsNil?"":"r")+(a.Setter.IsNil?"":"w"),@static=!sig.Header.IsInstance});
                }
                foreach(var mh in d.GetMethods()) {
                    var q=r.GetMethodDefinition(mh);
                    string name=r.GetString(q.Name);
                    if(Regex.IsMatch(name,@"^(get_|set_|\.|_|Method_)")) continue;
                    var sig=q.DecodeSignature(this,null);
                    var parameters=new List<object>();
                    var parms=q.GetParameters().Select(x=>r.GetParameter(x)).Where(x=>x.SequenceNumber>0).ToDictionary(x=>(int)x.SequenceNumber);
                    for(int i=0;i<sig.ParameterTypes.Length;i++) {
                        Parameter a;
                        bool known=parms.TryGetValue(i+1,out a);
                        var item=new Dictionary<string,object>();
                        item["name"]=known?r.GetString(a.Name):"arg"+i;
                        item["type"]=sig.ParameterTypes[i];
                        if(known && (a.Attributes & ParameterAttributes.HasDefault)!=0 && !a.GetDefaultValue().IsNil)
                            item["default"]=ConstantValue(r,a.GetDefaultValue());
                        if(known && (a.Attributes & ParameterAttributes.Out)!=0) item["out"]=true;
                        parameters.Add(item);
                    }
                    m.Add(new {name,returnType=sig.ReturnType,parameters,@static=!sig.Header.IsInstance,token=MetadataTokens.GetToken(mh).ToString("X8")});
                }
                foreach(var fh in d.GetFields()) {
                    var q=r.GetFieldDefinition(fh);
                    string name=r.GetString(q.Name);
                    if(Regex.IsMatch(name,@"^(Native(Field|Method)InfoPtr_|value__)|_k__BackingField$")) continue;
                    var field=new Dictionary<string,object>();
                    field["name"]=name;field["type"]=q.DecodeSignature(this,null);
                    if((q.Attributes & FieldAttributes.HasDefault)!=0 && !q.GetDefaultValue().IsNil)
                        field["value"]=ConstantValue(r,q.GetDefaultValue());
                    f.Add(field);
                }
                types.Add(new {name=n,file=Path.GetFileName(path),@base=Resolve(r,d.BaseType),properties=p,methods=m,fields=f});
            }
        }
        return types;
    }
}
'@
}
$decoder=[EditorSignature]::new()
$sources = @()
$types = foreach ($file in 'Assembly-CSharp.dll','IL.dll') {
    $path=Join-Path $dir $file
    $sources += [ordered]@{file=$file;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash}
    $decoder.Read($path)
}
$data = [ordered]@{sources=$sources;types=@($types)}
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($outPath)) | Out-Null
$data | ConvertTo-Json -Depth 14 -Compress | Set-Content -LiteralPath $outPath -Encoding utf8NoBOM
"$($types.Count) types -> $outPath"
