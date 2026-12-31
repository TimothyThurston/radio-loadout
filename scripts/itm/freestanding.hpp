// Small runtime for NTIA ITM in a browser. No host I/O or allocator.
// Only the real-valued functions listed here are imported from JavaScript.
extern "C" {
double pow(double,double);
double exp(double);
double log(double);
double log10(double);
double cos(double);
double sin(double);
}
inline double sqrt(double x){ return __builtin_sqrt(x); }
inline double abs(double x){ return __builtin_fabs(x); }
inline double fabs(double x){ return abs(x); }
inline double fdim(double x,double y){ return x>y?x-y:0; }

// Operations used for ground impedance and two-ray reflection.
template<typename T> struct complex {
    T r,i;
    complex(T re=0,T im=0):r(re),i(im){}
    T real()const{return r;}
    T imag()const{return i;}
    friend complex operator+(complex x,complex y){return {x.r+y.r,x.i+y.i};}
    friend complex operator-(complex x,complex y){return {x.r-y.r,x.i-y.i};}
    friend complex operator*(complex x,T y){return {x.r*y,x.i*y};}
    friend complex operator/(complex x,complex y){
        T den=y.r*y.r+y.i*y.i;
        return {(x.r*y.r+x.i*y.i)/den,(x.i*y.r-x.r*y.i)/den};
    }
    friend T abs(complex x){return sqrt(x.r*x.r+x.i*x.i);}
    // ITM uses sqrt only on epsilon - 1 with a positive imaginary part.
    friend complex sqrt(complex x){
        T re=sqrt((abs(x)+x.r)*0.5);
        return {re,x.i/(2*re)};
    }
};

// Partition in descending order as used by ComputeDeltaH.
static double selectRank(double *v,int n,int k){
    int lo=0,hi=n-1;
    while(lo<hi){
        double pivot=v[(lo+hi)/2];
        int i=lo,j=hi;
        while(i<=j){
            while(v[i]>pivot) i++;
            while(v[j]<pivot) j--;
            if(i<=j){
                double tmp=v[i]; v[i++]=v[j]; v[j--]=tmp;
            }
        }
        if(k<=j) hi=j;
        else if(k>=i) lo=i;
        else break;
    }
    return v[k];
}
