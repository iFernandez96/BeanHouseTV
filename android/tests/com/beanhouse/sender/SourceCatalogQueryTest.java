package com.beanhouse.sender;

import java.util.Arrays;
import java.util.List;

public final class SourceCatalogQueryTest {
    private static final class Row {final String type,name;final long modified,size;Row(String t,String n,long m,long s){type=t;name=n;modified=m;size=s;}}
    private static final SourceCatalogQuery.Adapter<Row> ADAPTER=new SourceCatalogQuery.Adapter<Row>(){
        public boolean directory(Row row){return"directory".equals(row.type);}public boolean image(Row row){return"image".equals(row.type);}public String name(Row row){return row.name;}public long modified(Row row){return row.modified;}public long size(Row row){return row.size;}
    };
    private static final List<Row> ROWS=Arrays.asList(new Row("video","clip10.mp4",200,300),new Row("image","photo2.jpg",400,200),new Row("directory","Album",0,0),new Row("video","clip2.mp4",300,100),new Row("image","photo10.jpg",100,400));
    private static String names(List<Row> rows){StringBuilder out=new StringBuilder();for(Row row:rows){if(out.length()>0)out.append(',');out.append(row.name);}return out.toString();}
    private static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args){
        check("Album,photo2.jpg,photo10.jpg".equals(names(SourceCatalogQuery.apply(ROWS,ADAPTER,new SourceCatalogQuery.Options("images","name","asc")))),"image filter before paging");
        check("Album,clip2.mp4,clip10.mp4".equals(names(SourceCatalogQuery.apply(ROWS,ADAPTER,new SourceCatalogQuery.Options("videos","name","asc")))),"video filter before paging");
        check("Album,photo2.jpg,clip2.mp4,clip10.mp4,photo10.jpg".equals(names(SourceCatalogQuery.apply(ROWS,ADAPTER,new SourceCatalogQuery.Options("all","modified","desc")))),"modified descending");
        check("Album,clip2.mp4,photo2.jpg,clip10.mp4,photo10.jpg".equals(names(SourceCatalogQuery.apply(ROWS,ADAPTER,new SourceCatalogQuery.Options("all","size","asc")))),"size ascending");
        SourceCatalogQuery.Options defaults=new SourceCatalogQuery.Options("bad","bad","bad");check("all".equals(defaults.media)&&"name".equals(defaults.sort)&&"asc".equals(defaults.direction),"safe defaults");
        System.out.println("SourceCatalogQueryTest passed");
    }
}
