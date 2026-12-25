// charaAuto portable library. All object addresses are content IDs, never caller paths.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static partial class Launcher {
    const string LibraryRoot = "UserData/library/";
    const string AssetsRoot = "abdata/";
    const string Registry = LibraryRoot+"records/";
    const string DefaultDir = LibraryRoot+"characters/0000/";
    const string DefaultFile = DefaultDir+"default.json";
    const string VersionsDir = LibraryRoot+"assemblies/0000/";
    const string HeadFile = LibraryRoot+"assemblies/0000/current.json";
    const int MaxDoc = 1024*1024, MaxRecord = 12*1024*1024;
    static readonly Dictionary<string,AssetInfo> Records=new Dictionary<string,AssetInfo>(StringComparer.Ordinal);
    static readonly List<Revision> Versions=new List<Revision>();
    static readonly List<string> Issues=new List<string>();
    static string Head="";
    static JavaScriptSerializer Parser() { return new JavaScriptSerializer { MaxJsonLength=MaxRecord,RecursionLimit=55 }; }
    public sealed class AssetInfo {
        public string format {get;set;}
        public string id {get;set;}
        public string name {get;set;}
        public string kind {get;set;}
        public long bytes {get;set;}
        public Dictionary<string,int> stats {get;set;}
        public string created {get;set;}
    }
    public sealed class Revision {
        public string id {get;set;}
        public string name {get;set;}
        public string date {get;set;}
        public string digest {get;set;}
        public string cardDigest {get;set;}
        public string parent {get;set;}
    }
    public sealed class DefaultPointer {
        public string revision {get;set;}
    }
    public sealed class Project {
        public string format {get;set;}
        public int version {get;set;}
        public string target {get;set;}
        public string name {get;set;}
        public string[] resources {get;set;}
    }
    public sealed class Published {
        public string revision {get;set;}
        public string manifestHash {get;set;}
    }
    public sealed class PublicationIndex {
        public string format {get;set;}
        public int version {get;set;}
        public string current {get;set;}
        public List<Published> releases {get;set;}
    }
    public sealed class RuntimeFile {
        public string path {get;set;}
        public long bytes {get;set;}
        public string sha256 {get;set;}
    }
    public sealed class Publication {
        public string format {get;set;}
        public int version {get;set;}
        public string revision {get;set;}
        public List<RuntimeFile> files {get;set;}
    }
    static RuntimeFile CurrentRuntime(){
        const string index = AssetsRoot+"registry/versions.json";
        if(!File.Exists(Local(index))) return null;
        var registry=Parser().Deserialize<PublicationIndex>(ReadText(index,MaxRecord));
        Require(registry!=null&&registry.format=="SSS.LibraryVersions"&&registry.version==1&&registry.releases!=null
            &&Regex.IsMatch(registry.current??"",@"\A[a-f0-9]{64}\z"),"资料库发布索引有误。");
        string id=registry.current;
        var record=registry.releases.Find(x=>x.revision==id);
        string text=ReadText(AssetsRoot+"registry/releases/"+id+"/manifest.json",MaxRecord);
        Require(record!=null&&record.manifestHash==Hash(Utf8.GetBytes(text)),"发布清单摘要错误。");
        var release=Parser().Deserialize<Publication>(text);
        Require(release!=null&&release.format=="SSS.Release"&&release.version==1&&release.revision==id&&release.files!=null,
            "资料库发布清单有误。");
        string zip="bundles/"+id+".sss.zip";
        var item=release.files.Find(x=>x.path==zip);
        Require(item!=null&&item.bytes>=22&&item.bytes<=256L*1024*1024&&new FileInfo(Local(AssetsRoot+zip)).Length==item.bytes,
            "已发布运行包缺失或长度异常。");
        return item;
    }
    static bool IsObjectId(string id) {
        return id!=null && Regex.IsMatch(id,@"\A[a-f0-9]{64}\.(glb|gltf|obj|png|jpg|jpeg|webp|json)\z");
    }
    static string ObjectPath(string id) {
        if(!IsObjectId(id)) throw new RequestError(400,"资产编号无效。");
        return LibraryRoot+"sources/"+id.Substring(65)+"/"+id.Substring(0,2)+"/"+id;
    }
    static string Hash(Stream input) {
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
    }
    static string Hash(byte[] data){ using(var stream=new MemoryStream(data,false)) return Hash(stream); }
    static string HashFile(string file){using(var input=File.OpenRead(file))return Hash(input);}
    static string ReadText(string rel,int limit) {
        var f=new FileInfo(Local(rel));
        if(!f.Exists || f.Length>limit)throw new InvalidDataException("记录缺失或过大");
        return File.ReadAllText(f.FullName,Utf8);
    }
    static void Require(bool ok,string why) { if(!ok) throw new RequestError(400,why); }
    static bool NameOk(string name){return !String.IsNullOrWhiteSpace(name) && name.Length<=240 && !Regex.IsMatch(name,@"[\x00-\x1F\x7F]");}
    static AssetInfo ParseRecord(string text,string id) {
        var record=Parser().Deserialize<AssetInfo>(text);
        Require(record!=null&&record.id==id&&record.format=="charaAuto.Asset/1"&&IsObjectId(id)&&NameOk(record.name),"资产记录格式错误。");
        var ext=id.Substring(65);
        Require(record.kind=="model" && (ext=="glb"||ext=="gltf"||ext=="obj") ||
          record.kind=="texture" && (ext=="png"||ext=="jpg"||ext=="jpeg"||ext=="webp") ||
          record.kind=="card" && ext=="png" || record.kind=="profile" && ext=="json","类型与格式不一致。");
        Require(record.stats!=null&&record.stats.Count<=40&&record.bytes>0&&record.bytes<=128*1024*1024,"资产统计无效。");
        return record;
    }
    static Revision Current(){
        if(!File.Exists(Local(HeadFile))) return null;
        var cur=Parser().Deserialize<Revision>(ReadText(HeadFile,8192));
        if(cur==null || cur.id==null || !ValidId(cur.id))throw new InvalidDataException("当前版本无效");
        return cur;
    }
    static void InitializeLibrary(bool deep){
        foreach(var folder in new[]{LibraryRoot+"sources",LibraryRoot+"records",LibraryRoot+"assemblies/0000",LibraryRoot+"characters/0000",Cards})
            Directory.CreateDirectory(Local(folder));
        lock(CardLock){
            Records.Clear();Versions.Clear();Issues.Clear();Head="";
            if(deep){
                try {
                    var file=CurrentRuntime();
                    if(file!=null && HashFile(Local(AssetsRoot+file.path))!=file.sha256)
                        Issues.Add("标准化运行包摘要不符。");
                } catch(Exception) { Issues.Add("发布版本或运行包已损坏。"); }
            }
            foreach(var file in new DirectoryInfo(Local(LibraryRoot+"records")).EnumerateFiles("*.json")){
                string id=Path.GetFileNameWithoutExtension(file.Name);
                if(!IsObjectId(id))continue;
                try{
                    var record=ParseRecord(ReadText(Registry+id+".json",MaxRecord),id);
                    var obj=new FileInfo(Local(ObjectPath(id)));
                    if(!obj.Exists||obj.Length!=record.bytes|| (deep&&HashFile(obj.FullName)!=id.Substring(0,64)))
                        throw new InvalidDataException();
                    Records.Add(id,record);
                }catch(Exception){ Issues.Add("缺失或损坏的资产 "+id); }
            }
            try{
                var cur=Current();
                Head=cur==null?"":cur.id;
                var visited=new HashSet<string>();
                while(cur!=null){
                    if(!ValidId(cur.id)||!visited.Add(cur.id))throw new InvalidDataException();
                    var meta=Parser().Deserialize<Revision>(ReadText(VersionsDir+cur.id+".meta.json",8192));
                    if(meta.id!=cur.id||!NameOk(meta.name))throw new InvalidDataException();
                    if(deep){
                        if(HashFile(Local(VersionsDir+meta.id+".json"))!=meta.digest ||
                          HashFile(Local(Cards+"/"+meta.id+".png"))!=meta.cardDigest)
                            Issues.Add("版本文件损坏 "+meta.id);
                        var doc=Parser().Deserialize<Project>(ReadText(VersionsDir+meta.id+".json",MaxDoc));
                        foreach(var id in doc.resources) if(!Records.ContainsKey(id)) Issues.Add("版本缺少所需资产 "+meta.id+" "+id);
                    }
                    Versions.Add(meta);
                    if(String.IsNullOrEmpty(meta.parent))break;
                    if(!ValidId(meta.parent))throw new InvalidDataException();
                    cur=new Revision{id=meta.parent};
                }
            }catch(Exception){Issues.Add("版本索引损坏。已保留全部原件。");}
        }
    }
    static void ReadExact(Stream input,byte[] buf) {
        for(int i=0;i<buf.Length;){
            int n=input.Read(buf,i,buf.Length-i);
            if(n<=0)throw new RequestError(400,"文件传输不完整。");
            i+=n;
        }
    }
    static int Number(byte[] bytes,int i){return (bytes[i]<<24)|(bytes[i+1]<<16)|(bytes[i+2]<<8)|bytes[i+3];}
    // Both endpoints use a 4-byte big endian length followed by UTF-8 JSON and a binary object.
    static byte[] Envelope(HttpListenerRequest req,int limit,long payload){
        Require(req.ContentLength64>4&&req.ContentLength64<=4+limit+payload,"文件大小无效。");
        var head=new byte[4];ReadExact(req.InputStream,head);int size=Number(head,0);
        Require(size>0&&size<=limit&&req.ContentLength64>size+4&&req.ContentLength64-4-size<=payload,"元数据长度无效。");
        var meta=new byte[size];ReadExact(req.InputStream,meta);return meta;
    }
    static void Register(HttpListenerRequest req,HttpListenerResponse resp,string id){
        Require(IsObjectId(id),"资产编号无效。");
        var meta=Envelope(req,MaxRecord,128L*1024*1024);
        var info=ParseRecord(Utf8.GetString(meta),id);
        Require(info.bytes==req.ContentLength64-4-meta.Length,"文件大小不匹配。");
        var dest=Local(ObjectPath(id));
        Directory.CreateDirectory(Path.GetDirectoryName(dest));
        var draft=Path.Combine(Path.GetDirectoryName(dest),Guid.NewGuid().ToString("N")+".part");
        try{
            using(var stream=new FileStream(draft,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
                req.InputStream.CopyTo(stream);
                stream.Flush(true);stream.Position=0;
                Require(stream.Length==info.bytes && Hash(stream)==id.Substring(0,64),"源文件摘要不一致。");
            }
            lock(CardLock){
                var file=Local(Registry+id+".json");
                if(File.Exists(dest)){
                    if(HashFile(dest)!=id.Substring(0,64))throw new RequestError(409,"库中同编号原件已损坏，请先移出损坏文件。");
                }else File.Move(draft,dest);
                if(!File.Exists(file))Save(file,meta,false);
                var saved=ParseRecord(ReadText(Registry+id+".json",MaxRecord),id);
                Records[id]=saved;
                Json(resp,saved);
            }
        }finally{if(File.Exists(draft))File.Delete(draft);}
    }
    static void CheckCard(byte[] png,byte[] doc){
        Require(IsPng(png),"需要 PNG 人物卡。");
        bool data=false,done=false;
        for(int i=8;i+12<=png.Length;){
            int size=Number(png,i);Require(size>=0&&size<=png.Length-i-12,"PNG 结构无效。");
            int tag=Number(png,i+4);
            if(tag==0x63615052){
                Require(!data&&size==doc.Length,"卡片记录重复或长度不匹配。");
                for(int j=0;j<size;j++)Require(png[i+8+j]==doc[j],"卡片和装配单不一致。");
                data=true;
            }
            i+=12+size;
            if(tag==0x49454e44){done=size==0&&i==png.Length;break;}
        }
        Require(data&&done,"PNG 缺少装配数据。");
    }
    static void Commit(HttpListenerRequest req,HttpListenerResponse resp){
        var doc=Envelope(req,MaxDoc,MaxPng);
        var project=Parser().Deserialize<Project>(Utf8.GetString(doc));
        Require(project!=null&&project.target=="0000"&&project.format=="charaAuto.Assembly"&&project.version==1&&NameOk(project.name),"装配记录不受支持。");
        Require(project.resources!=null&&project.resources.Length>0&&project.resources.Length<=512,"没有可保存的资源。");
        var png=new byte[(int)(req.ContentLength64-doc.Length-4)];ReadExact(req.InputStream,png);CheckCard(png,doc);
        lock(CardLock){
            var mutex=Local(VersionsDir+"write.lock");
            using(var gate=new FileStream(mutex,FileMode.OpenOrCreate,FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose)){
                var prior=Current();
                if((prior==null?"new":prior.id)!=req.Headers["X-Parent"])throw new RequestError(409,"其他窗口已保存更新版本。请先导出当前装配单再刷新。");
                bool model=false;
                foreach(var key in project.resources){
                    AssetInfo info;
                    if(!IsObjectId(key)||!Records.TryGetValue(key,out info))throw new RequestError(409,"有未登记的依赖。");
                    if(HashFile(Local(ObjectPath(key)))!=key.Substring(0,64))throw new RequestError(409,"原件摘要发生变化。");
                    if(info.kind=="model")model=true;
                }
                Require(model,"保存前需要载入模型。");
                var id=Guid.NewGuid().ToString("N");
                var item=new Revision{id=id,name=project.name,date=DateTime.UtcNow.ToString("o"),digest=Hash(doc),cardDigest=Hash(png),parent=prior==null?"":prior.id};
                var meta=Utf8.GetBytes(Parser().Serialize(item));
                var source=Local(VersionsDir+id+".json");var card=Local(Cards+"/"+id+".png");
                Save(source,doc,false);Save(card,png,false);
                Require(HashFile(source)==item.digest&&HashFile(card)==item.cardDigest,"存档回读失败，原有版本保留。");
                Save(Local(VersionsDir+id+".meta.json"),meta,false);
                Save(Local(HeadFile),meta,true);
                Head=id;Versions.Insert(0,item);Json(resp,item);
            }
        }
    }
    static void SendChecked(HttpListenerResponse resp,string path,string digest,string type){
        using(var data=File.OpenRead(Local(path))){
            if(Hash(data)!=digest)throw new RequestError(409,"文件摘要错误，已停止加载该项。");
            data.Position=0;resp.ContentType=type;resp.ContentLength64=data.Length;data.CopyTo(resp.OutputStream);
        }
    }
    // Optional user-supplied starting point, separate from saved revisions and the active release.
    static bool RevisionId(string id){
        return id!=null&&Regex.IsMatch(id,@"\A[a-f0-9]{32}\z");
    }
    static string ReadDefaultPointer(){
        string path=Local(DefaultFile);
        if(Directory.Exists(path))throw new RequestError(409,"default.json 应为文件。");
        if(!File.Exists(path))return "";
        try{
            var pointer=Parser().Deserialize<DefaultPointer>(ReadText(DefaultFile,1024));
            if(pointer!=null&&(pointer.revision==""||RevisionId(pointer.revision)))return pointer.revision;
        }catch(ArgumentException){}catch(InvalidOperationException){}catch(InvalidDataException){}
        throw new RequestError(409,"默认人物记录损坏。请从历史版本重新指定默认人物。");
    }
    // Only saved revisions in the history chain are eligible. Verify all source bytes when pinning.
    static void CheckDefaultRevision(string id,bool deep){
        if(!Versions.Exists(v=>v.id==id))InitializeLibrary(false);
        var revision=Versions.Find(v=>v.id==id);
        if(revision==null)throw new RequestError(404,"默认人物所指的保存版本不存在，请重新指定。");
        try{
            var text=ReadText(VersionsDir+id+".json",MaxDoc);
            var card=new FileInfo(Local(Cards+"/"+id+".png"));
            Require(Hash(Utf8.GetBytes(text))==revision.digest&&card.Exists&&card.Length<=MaxPng&&
                HashFile(card.FullName)==revision.cardDigest,"默认人物的装配单或卡片已损坏。");
            var project=Parser().Deserialize<Project>(text);
            Require(project!=null&&project.format=="charaAuto.Assembly"&&project.version==1&&project.target=="0000"
                &&project.resources!=null&&project.resources.Length>0&&project.resources.Length<=512,"默认人物的装配单无效。");
            bool model=false;
            foreach(string key in project.resources){
                AssetInfo asset;
                if(!IsObjectId(key)||!Records.TryGetValue(key,out asset))throw new RequestError(409,"默认人物缺少已登记的资产。");
                var file=new FileInfo(Local(ObjectPath(key)));
                Require(file.Exists&&file.Length==asset.bytes&&(!deep||HashFile(file.FullName)==key.Substring(0,64)),
                    "默认人物的资产缺失或损坏。");
                if(asset.kind=="model")model=true;
            }
            Require(model,"默认人物需要已登记的模型。");
        }catch(RequestError){throw;}
        catch(Exception){throw new RequestError(409,"默认人物的保存版本无法读取，请检查原件或重新指定版本。");}
    }
    static void SetDefaultCharacter(HttpListenerRequest req,HttpListenerResponse resp){
        Require(req.ContentLength64==5||req.ContentLength64==32,"请提供角色版本编号或 clear。");
        var body=new byte[(int)req.ContentLength64];
        ReadExact(req.InputStream,body);
        string id=Utf8.GetString(body);
        if(id=="clear")id="";
        else Require(RevisionId(id),"角色版本编号无效。");
        string expected=req.Headers["X-Default-Revision"];
        if(expected=="none")expected="";
        else Require(expected==null||RevisionId(expected),"原默认人物编号无效。");
        lock(CardLock){
            if(id!="")CheckDefaultRevision(id,true);
            string path=Local(DefaultFile);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            FileStream gate;
            try{
                gate=new FileStream(Local(DefaultDir+"default.lock"),FileMode.CreateNew,FileAccess.Write,
                    FileShare.None,1,FileOptions.DeleteOnClose);
            }catch(IOException){throw new RequestError(409,"其他窗口正在更新默认人物，请稍后重试。");}
            using(gate){
                if(expected!=null&&ReadDefaultPointer()!=expected)
                    throw new RequestError(409,"其他窗口已更新默认人物，请刷新后重试。");
                var next=new DefaultPointer{revision=id};
                Save(Local(DefaultFile),Utf8.GetBytes(Parser().Serialize(next)),true);
            }
        }
        Json(resp,new {revision=id});
    }
    static void DefaultCharacter(HttpListenerResponse resp,bool metadata){
        string revision;
        lock(CardLock){
            revision=ReadDefaultPointer();
            if(revision!="")CheckDefaultRevision(revision,false);
        }
        if(revision!=""){
            if(!metadata)throw new RequestError(409,"默认人物已指定为保存版本，请重新读取。");
            Json(resp,new {revision,file="",bytes=0});
            return;
        }
        const string model="default.glb",bundle="default.sss.zip";
        string modelPath=Local(DefaultDir+model),bundlePath=Local(DefaultDir+bundle);
        Require(!Directory.Exists(modelPath)&&!Directory.Exists(bundlePath),"默认人物需要文件，不能使用同名目录。");
        bool glb=File.Exists(modelPath),zip=File.Exists(bundlePath);
        if(glb&&zip)throw new RequestError(409,"默认人物文件冲突。请在 UserData/library/characters/0000 中只保留 default.glb 或 default.sss.zip 其中一个。");
        if(!glb&&!zip){
            if(!metadata)throw new RequestError(404,"尚未提供默认人物文件。");
            Json(resp,new {revision,file="",bytes=0});
            return;
        }
        string name=glb?model:bundle;
        int limit=glb?128:256;
        using(var data=File.OpenRead(glb?modelPath:bundlePath)){
            Require(data.Length>0,"默认人物文件为空。");
            if(data.Length>limit*1024L*1024)throw new RequestError(413,name+" 不能超过 "+limit+" MiB。");
            if(metadata){Json(resp,new {revision,file=name,bytes=data.Length});return;}
            resp.ContentType=Mime(name);
            resp.ContentLength64=data.Length;
            data.CopyTo(resp.OutputStream);
        }
    }
    static void RouteLibrary(HttpListenerRequest req,HttpListenerResponse resp,string path){
        bool get=req.HttpMethod=="GET";
        if(!get&&path=="api/default"){SetDefaultCharacter(req,resp);return;}
        if(get&&(path=="api/default"||path=="api/default/file")){
            DefaultCharacter(resp,path=="api/default");
            return;
        }
        if(get&&path=="api/runtime"){
            var file=CurrentRuntime();
            if(file==null)throw new RequestError(404,"本机库还没有发布版本，可以从文件打开标准化运行包。");
            SendChecked(resp,AssetsRoot+file.path,file.sha256,"application/zip");
            return;
        }
        if(get && path=="api/catalog"){
            lock(CardLock){
                InitializeLibrary(false);
                Json(resp,new {assets=Records.Values,versions=Versions,head=Head,issues=Issues});
            }
            return;
        }
        if(!get&&path=="api/save"){Commit(req,resp);return;}
        var p=path.Split('/');
        if(p.Length==3&&p[0]=="api"){
            string id=p[2];
            if(!get&&p[1]=="assets"){Register(req,resp,id);return;}
            if(get&&IsObjectId(id)){
                lock(CardLock){if(!Records.ContainsKey(id))throw new RequestError(404,"未登记的资源。");}
                if(p[1]=="assets"){SendChecked(resp,ObjectPath(id),id.Substring(0,64),Mime(id));return;}
                if(p[1]=="records"){SendFile(resp,Local(Registry+id+".json"),"application/json; charset=utf-8",false);return;}
            }
            if(get&&ValidId(id)){
                Revision version;lock(CardLock){version=Versions.Find(v=>v.id==id);}
                if(version==null)throw new RequestError(404,"未找到角色版本。");
                if(p[1]=="projects"){SendChecked(resp,VersionsDir+id+".json",version.digest,"application/json; charset=utf-8");return;}
                if(p[1]=="cards"){SendChecked(resp,Cards+"/"+id+".png",version.cardDigest,"image/png");return;}
            }
        }
        throw new RequestError(404,"未找到资源。");
    }
}
