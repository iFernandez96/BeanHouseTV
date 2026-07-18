package com.beanhouse.sender;

public final class CatalogQueryTest {
    private static int assertions;
    public static void main(String[] args){check("space film".equals(CatalogQuery.normalize("  space   film ")));check(CatalogQuery.matches("My Space Film.mkv","SPACE"));check(!CatalogQuery.matches("Other.mkv","space"));check(CatalogQuery.browsableMediaName("Movie.mp4"));check(!CatalogQuery.browsableMediaName(".temp-camera.mp4"));check(!CatalogQuery.browsableMediaName(null));check(CatalogQuery.belongsTo("Movie.srt","Movie.mkv"));check(CatalogQuery.belongsTo("Movie.en.forced.vtt","Movie.mp4"));check(!CatalogQuery.belongsTo("Movie Two.srt","Movie.mp4"));check("en".equals(CatalogQuery.language("Movie.en.forced.srt","Movie.mkv")));check(CatalogQuery.forced("Movie.en.forced.srt","Movie.mkv"));check("EN • Forced".equals(CatalogQuery.label("Movie.en.forced.srt","Movie.mkv")));check("text/vtt".equals(CatalogQuery.mime("x.vtt")));check(CatalogQuery.isSubtitle("x.SAMI"));System.out.println("CatalogQueryTest passed: "+assertions+" assertions");}
    private static void check(boolean value){assertions++;if(!value)throw new AssertionError();}
}
