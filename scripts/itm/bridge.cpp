// Synchronous calls on one browser thread. The caller supplies uncurved
// elevations (m AMSL), from transmitter to receiver, at equal intervals.
static double profile[8195], result[6];
extern "C" double *terrain(){return profile+2;}
extern "C" double *outputs(){return result;}
extern "C" int predict(int intervals,double step,double tx,double rx,double mhz,
                       int climate,double n0,int polarization,double epsilon,double sigma,
                       double reliability,double confidence){
    if(intervals<2 || intervals>8192 || !(step>0)) return -1;
    profile[0]=intervals;
    profile[1]=step;
    IntermediateValues detail{};
    long flags=0;
    int status=ITM_P2P_CR_Ex(tx,rx,profile,climate,n0,mhz,polarization,epsilon,sigma,
                             12,confidence,reliability,result,&flags,&detail);
    result[1]=detail.delta_h__meter;
    result[2]=detail.mode;
    result[3]=detail.N_s;
    result[4]=flags;
    result[5]=detail.A_fs__db;
    return status;
}
