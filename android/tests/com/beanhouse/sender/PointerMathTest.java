package com.beanhouse.sender;

public final class PointerMathTest {
    private static int assertions;
    private static void check(boolean value,String message){assertions++;if(!value)throw new AssertionError(message);}

    public static void main(String[] args){
        float density=3f;   // a typical modern phone; scale is SENSITIVITY*2/density

        // Whole-unit motion passes straight through (scaled).
        PointerMath math=new PointerMath();
        int[] units=math.consume(30f,-15f,density);
        check(units[0]==32&&units[1]==-16,"30px,-15px at density 3 scale to 32,-16 units (got "+units[0]+","+units[1]+")");

        // Sub-unit motion accumulates instead of vanishing: ten 0.3-unit nudges land 3 units.
        math=new PointerMath();
        int landed=0;
        for(int i=0;i<10;i++)landed+=math.consume(0.28125f,0,density)[0];   // 0.28125px*1.0667=0.3 units
        check(landed==3,"ten 0.3-unit nudges accumulate to 3 units (got "+landed+")");

        // The remainder never double-counts: consuming exactly 1 unit leaves nothing behind.
        math=new PointerMath();
        math.consume(0.9375f,0,density);   // exactly 1.0 units
        check(math.consume(0f,0f,density)[0]==0,"no phantom remainder after a whole unit");

        // Negative motion accumulates symmetrically (Java int-cast truncates toward zero).
        math=new PointerMath();
        int negative=0;
        for(int i=0;i<10;i++)negative+=math.consume(-0.28125f,0,density)[0];
        check(negative==-3,"negative sub-unit motion accumulates to -3 (got "+negative+")");

        // reset() drops remainders so a new gesture starts clean.
        math=new PointerMath();
        math.consume(0.46875f,0.46875f,density);   // 0.5 units parked in each axis
        math.reset();
        units=math.consume(0.46875f,0f,density);
        check(units[0]==0,"reset cleared the parked half-unit");

        // Degenerate density falls back to raw sensitivity instead of dividing by zero.
        math=new PointerMath();
        units=math.consume(10f,0f,0f);
        check(units[0]==16,"density<=0 falls back to SENSITIVITY (got "+units[0]+")");

        // Tap classification: small travel + quick lift = click; either violation = drag.
        check(PointerMath.isTap(10f,120,density),"small quick touch is a tap");
        check(!PointerMath.isTap(10f,PointerMath.TAP_MAX_MS+1,density),"slow lift is not a tap");
        check(!PointerMath.isTap(PointerMath.TAP_SLOP_DP*density+1f,120,density),"long travel is not a tap");
        check(PointerMath.isTap(PointerMath.TAP_SLOP_DP*density,PointerMath.TAP_MAX_MS,density),"boundary values still tap");
        check(PointerMath.isTap(1f,1,0f),"degenerate density still classifies");

        System.out.println("PointerMathTest passed: "+assertions+" assertions");
    }
}
